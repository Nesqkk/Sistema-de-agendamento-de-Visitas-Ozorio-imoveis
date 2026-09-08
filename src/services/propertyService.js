import { pool } from '../db/pool.js';

export async function listProperties({ q = '', neighborhood = '' } = {}) {
  const values = [];
  const where = ['active = TRUE'];

  if (q) {
    values.push(`%${q}%`);
    where.push(`(code ILIKE $${values.length} OR title ILIKE $${values.length} OR COALESCE(address,'') ILIKE $${values.length})`);
  }
  if (neighborhood) {
    values.push(neighborhood);
    where.push(`neighborhood = $${values.length}`);
  }

  const result = await pool.query(
    `SELECT * FROM properties WHERE ${where.join(' AND ')} ORDER BY neighborhood NULLS LAST, code`,
    values
  );
  return result.rows;
}

export async function getPropertyById(id) {
  const result = await pool.query('SELECT * FROM properties WHERE id = $1 AND active = TRUE', [id]);
  return result.rows[0] || null;
}

export async function getPropertyByCode(code) {
  const result = await pool.query('SELECT * FROM properties WHERE code = $1 AND active = TRUE', [String(code)]);
  return result.rows[0] || null;
}

export async function getNeighborhoods() {
  const result = await pool.query(
    `SELECT DISTINCT neighborhood FROM properties WHERE active = TRUE AND neighborhood IS NOT NULL AND neighborhood <> '' ORDER BY neighborhood`
  );
  return result.rows.map((row) => row.neighborhood);
}
