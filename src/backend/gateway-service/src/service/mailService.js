import nodemailer from 'nodemailer';
import config from '../config.js';

// Envío de emails. Si no hay SMTP configurado (desarrollo), el contenido se escribe en el log
// para poder seguir el enlace igualmente. Los tests sustituyen sus métodos por versiones falsas.

let transporter;
const getTransporter = () => {
  transporter ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  return transporter;
};

const mailService = {
  async sendPasswordReset({ to, name, link, ttlMinutes }) {
    if (!config.smtp.host) {
      console.log(`[mail] SMTP not configured. Password reset link for ${to}: ${link}`);
      return;
    }
    await getTransporter().sendMail({
      from: config.smtp.from,
      to,
      subject: 'Reset your LIVEXP password',
      text:
        `Hi ${name},\n\n` +
        `We received a request to reset your LIVEXP password. Open this link to choose a new one:\n\n` +
        `${link}\n\n` +
        `The link expires in ${ttlMinutes} minutes and can only be used once.\n` +
        `If you didn't ask for this, you can ignore this email: your password won't change.\n`,
    });
  },
};

export default mailService;
