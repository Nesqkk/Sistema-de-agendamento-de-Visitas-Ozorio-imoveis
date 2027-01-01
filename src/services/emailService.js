import { visitSummary } from './visitMessages.js';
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

  const recipients = [appointment.client_email, appointment.attendant_email].filter(Boolean);
  if (!recipients.length) return { skipped: true };

  const pending = appointment.status === 'pending';
  const subject = `${pending ? 'Solicitação recebida' : 'Visita confirmada'} - imóvel ${appointment.code}`;
  const text = [
    `Olá, ${appointment.client_name}!`,
    pending
      ? `Recebemos sua solicitação de visita ao ${visitSummary(appointment)}. Aguarde a confirmação da equipe.`
      : `Confirmamos sua visita ao ${visitSummary(appointment)}.`,
    !pending && appointment.address ? `Endereço do imóvel: ${appointment.address}` : '',
    `Acompanhe sua visita em ${config.baseUrl}/sucesso/${appointment.public_token}`
  ].filter(Boolean).join('\n\n');

  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await tx.sendMail({ from: config.mail.from, bcc: recipients, subject, text });
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 750));
    }
  }
  throw lastError;
}
