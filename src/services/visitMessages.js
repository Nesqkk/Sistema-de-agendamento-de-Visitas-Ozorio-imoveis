import { formatVisitDate } from '../utils/time.js';

export function visitSummary(appointment) {
  const start = String(appointment.start_time).slice(0, 5);
  const end = String(appointment.end_time).slice(0, 5);
  return `imóvel ${appointment.code} em ${formatVisitDate(appointment.visit_date)}, das ${start} às ${end}`;
}

// São links para o atendente ou o cliente revisarem a mensagem antes do envio.
export function whatsappLink(phone, message) {
  const digits = String(phone || '').replace(/\D/g, '');
  const number = /^\d{10,11}$/.test(digits) ? '55' + digits : digits;
  if (!/^\d{12,15}$/.test(number)) return '';
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function confirmationLink(row) {
  return whatsappLink(row.client_phone,
    `Olá, ${row.client_name}! A Ozorio Imóveis confirmou sua visita ao ${visitSummary(row)}.`);
}
