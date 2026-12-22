import SMTPTransport from 'nodemailer/lib/smtp-transport';
import { validateMailEnv } from '../config/env';

/**
 * Transporte de correo (spec A 3.1). Con SMTP_HOST, un servidor SMTP propio: SMTP_PORT (587 por
 * defecto), SMTP_SECURE (false por defecto) y, si existen, SMTP_USER y SMTP_PASS. Sin SMTP_HOST,
 * el de hoy: Gmail con EMAIL_USER y EMAIL_APP_PASSWORD, así que producción no cambia.
 */
export function buildTransportOptions(
  source: NodeJS.ProcessEnv = process.env
): SMTPTransport.Options {
  const env = validateMailEnv(source);
  const timeouts = {
    connectionTimeout: 30000,
    greetingTimeout: 30000,
    socketTimeout: 45000,
    dnsTimeout: 15000,
  };
  if (env.SMTP_HOST) {
    return {
      ...timeouts,
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
    };
  }
  return {
    ...timeouts,
    service: 'gmail',
    auth: { user: env.EMAIL_USER, pass: env.EMAIL_APP_PASSWORD },
  };
}

/** Remitente de los correos: MAIL_FROM o, si falta, EMAIL_USER. El contacto llega a EMAIL_USER. */
export function mailFrom(source: NodeJS.ProcessEnv = process.env): string | undefined {
  const env = validateMailEnv(source);
  return env.MAIL_FROM ?? env.EMAIL_USER;
}
