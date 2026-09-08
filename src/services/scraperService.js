import axios from 'axios';
import * as cheerio from 'cheerio';
import { config } from '../config.js';
import { pool } from '../db/pool.js';

function clean(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function extractCode(text) {
  return clean(text).match(/C[oó]d(?:igo)?\s*:?\s*(\d+)/i)?.[1] || null;
}

function inferNeighborhood(text) {
  const value = clean(text);
  const patterns = [
    /(?:em|no|na|bairro|-)\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ' ]{2,35})(?:,|\s+-\s+)?\s*Arauc[aá]ria/i,
    /(?:bairro|-)\s*[:\-]?\s*([A-ZÀ-Ý][A-Za-zÀ-ÿ' ]{2,35})(?:\s|$)/i
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (match?.[1]) return clean(match[1]).replace(/\s+(para|de|com)$/i, '');
  }
  return null;
}

function pickCard($, codeNode) {
  let current = $(codeNode);
  for (let i = 0; i < 6; i += 1) {
    current = current.parent();
    if (!current.length) break;
    const text = clean(current.text());
    if (text.length > 80 && text.length < 5000 && /R\$|aluguel|loca[cç][aã]o/i.test(text)) return current;
  }
  return $(codeNode).parent();
}

function parsePage(html, sourceUrl) {
  const $ = cheerio.load(html);
  const properties = [];
  const seen = new Set();

  $('body *').each((_, node) => {
    const ownText = clean($(node).clone().children().remove().end().text());
    if (!/C[oó]d(?:igo)?\s*:?\s*\d+/i.test(ownText)) return;
    const code = extractCode(ownText);
    if (!code || seen.has(code)) return;

    const card = pickCard($, node);
    const cardText = clean(card.text());
    const headings = card.find('h1,h2,h3,h4').map((__, el) => clean($(el).text())).get();
    const title = headings.find((value) => value && !/R\$|C[oó]d/i.test(value)) || `Imóvel cód. ${code}`;
    const priceText = cardText.match(/R\$\s*[\d\.]+(?:,\d{2})?(?:\s*\/\s*aluguel)?/i)?.[0] || '';
    const imageUrl = card.find('img').first().attr('src') || card.find('img').first().attr('data-src') || '';
    const href = card.find('a[href]').first().attr('href') || '';
    let url = sourceUrl;
    if (href) {
      try { url = new URL(href, sourceUrl).toString(); } catch { url = sourceUrl; }
    }

    properties.push({
      code,
      title,
      neighborhood: inferNeighborhood(`${title} ${cardText}`),
      address: null,
      priceText: clean(priceText),
      url,
      imageUrl,
      raw: { excerpt: cardText.slice(0, 1200) }
    });
    seen.add(code);
  });

  // Fallback para páginas cujo DOM não mantém o cartão em um contêiner claro.
  if (!properties.length) {
    const bodyText = clean($('body').text());
    const matches = [...bodyText.matchAll(/C[oó]d(?:igo)?\s*:?\s*(\d+)/gi)];
    for (const match of matches) {
      const code = match[1];
      if (seen.has(code)) continue;
      const start = Math.max(0, match.index - 350);
      const end = Math.min(bodyText.length, match.index + 500);
      const excerpt = bodyText.slice(start, end);
      properties.push({
        code,
        title: `Imóvel cód. ${code}`,
        neighborhood: inferNeighborhood(excerpt),
        address: null,
        priceText: excerpt.match(/R\$\s*[\d\.]+(?:,\d{2})?/i)?.[0] || '',
        url: sourceUrl,
        imageUrl: '',
        raw: { excerpt }
      });
      seen.add(code);
    }
  }

  return properties;
}

export async function scrapeProperties() {
  const all = new Map();
  let emptyPages = 0;

  for (let page = 1; page <= config.propertySyncMaxPages; page += 1) {
    const url = new URL(config.propertySourceUrl);
    if (page > 1) url.searchParams.set('page', String(page));

    const response = await axios.get(url.toString(), {
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ManoelOzorioScheduler/2.0; +https://www.manoelozorioimoveis.com.br/)'
      }
    });

    const parsed = parsePage(response.data, url.toString());
    const before = all.size;
    for (const item of parsed) all.set(item.code, item);

    if (all.size === before) emptyPages += 1;
    else emptyPages = 0;
    if (emptyPages >= 2) break;
  }

  return [...all.values()];
}

export async function syncProperties() {
  const items = await scrapeProperties();
  if (!items.length) throw new Error('A sincronização não encontrou imóveis. Os dados existentes não foram alterados.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const syncedCodes = [];

    for (const item of items) {
      syncedCodes.push(item.code);
      await client.query(
        `INSERT INTO properties
         (code, title, neighborhood, address, price_text, url, image_url, active, source, raw, synced_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,'manoel-ozorio-site',$8,NOW())
         ON CONFLICT (code) DO UPDATE SET
           title = EXCLUDED.title,
           neighborhood = COALESCE(EXCLUDED.neighborhood, properties.neighborhood),
           address = COALESCE(EXCLUDED.address, properties.address),
           price_text = EXCLUDED.price_text,
           url = EXCLUDED.url,
           image_url = CASE WHEN EXCLUDED.image_url <> '' THEN EXCLUDED.image_url ELSE properties.image_url END,
           active = TRUE,
           raw = EXCLUDED.raw,
           synced_at = NOW()`,
        [item.code, item.title, item.neighborhood, item.address, item.priceText, item.url, item.imageUrl, item.raw]
      );
    }

    await client.query(
      `UPDATE properties SET active = FALSE, synced_at = NOW()
       WHERE source = 'manoel-ozorio-site' AND NOT (code = ANY($1::text[]))`,
      [syncedCodes]
    );

    await client.query('COMMIT');
    return { count: items.length, codes: syncedCodes };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
