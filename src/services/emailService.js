import nodemailer from 'nodemailer';
import { config } from '../config.js';

function transporter() {
  if (!config.mail.enabled) return null;
  return nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.port === 465,
    requireTLS: config.mail.useTls,
    auth: config.mail.username ? { user: config.mail.username, pass: config.mail.password } : undefined
  });
}

export async function sendAppointmentConfirmation(appointment) {
  const tx = transporter();
  if (!tx) return { skipped: true };

  const recipients = [appointment.client_email, appointment.attendant?.email].filter(Boolean);
  if (!recipients.length) return { skipped: true };

  const subject = `Visita confirmada - imóvel ${appointment.property.code}`;
  const text = [
    `Olá ${appointment.client_name},`,
    '',
    `Sua visita ao imóvel ${appointment.property.code} foi confirmada.`,
    `Data: ${appointment.visit_date}`,
    `Horário: ${String(appointment.start_time).slice(0, 5)} até ${String(appointment.end_time).slice(0, 5)}`,
    appointment.property.address ? `Endereço: ${appointment.property.address}` : '',
    '',
    `Gerenciar agendamento: ${config.baseUrl}/sucesso/${appointment.public_token}`
  ].filter(Boolean).join('\n');

  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await tx.sendMail({ from: config.mail.from, to: recipients.join(','), subject, text });
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 750));
    }
  }
  throw lastError;
}
