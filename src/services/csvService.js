function csvCell(value) {
  const text = value == null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function appointmentsToCsv(rows) {
  const headers = ['Data', 'Início', 'Fim', 'Código', 'Imóvel', 'Bairro', 'Cliente', 'Telefone', 'E-mail', 'Atendente', 'Status'];
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push([
      row.visit_date,
      String(row.start_time).slice(0, 5),
      String(row.end_time).slice(0, 5),
      row.code,
      row.title,
      row.neighborhood,
      row.client_name,
      row.client_phone,
      row.client_email,
      row.attendant_name,
      row.status
    ].map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}
