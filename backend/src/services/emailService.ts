import nodemailer, { Transporter } from 'nodemailer';
import ejs from 'ejs';
import path from 'path';
import fs from 'fs';
import { pool } from '../database';
import { getAppUrl, getPasswordResetUrl } from '../utils/urlHelpers';
import { escapeHtml } from '../utils/htmlText';
import logger from '../config/logger';
import { buildTransportOptions, mailFrom } from './emailTransport';

/** Junto al módulo compilado: dist/templates/emails (las copia el postbuild) o src/templates/emails. */
export const TEMPLATES_DIR = path.join(__dirname, '../templates/emails');

type Render = (data: ejs.Data) => string;
let reminderTemplates: { html: Render; text: Render } | undefined;

/**
 * Lee y compila las plantillas de recordatorio. La llama el arranque (index.ts): si faltan o no
 * compilan, el backend no arranca, en lugar de fallar con el primer correo (spec A 3.1).
 */
export function loadEmailTemplates(dir: string = TEMPLATES_DIR): void {
  const compile = (file: string): Render => {
    const full = path.join(dir, file);
    try {
      return ejs.compile(fs.readFileSync(full, 'utf8'), { filename: full });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Plantilla de correo no válida o ausente (${full}): ${reason}`);
    }
  };
  reminderTemplates = { html: compile('reminder.ejs'), text: compile('reminder.txt.ejs') };
}

let transporter: Transporter | undefined;

/** El transporte se crea con el primer correo, con las variables ya cargadas y validadas. */
function getTransporter(): Transporter {
  transporter ??= nodemailer.createTransport(buildTransportOptions());
  return transporter;
}

export const emailService = {
  // Función existente para recordatorios
  async sendReminderEmail(
    userId: string,
    reminderTitle: string,
    reminderDescription: string,
    reminderDateTime: Date,
    hasTime = true
  ): Promise<boolean> {
    try {
      // Obtener información del usuario
      const userResult = await pool.query('SELECT email, username FROM users WHERE id = $1', [
        userId,
      ]);

      if (userResult.rows.length === 0 || !userResult.rows[0].email) {
        logger.error('Usuario no encontrado o sin correo electrónico');
        throw new Error('Usuario no disponible para correo');
      }

      const user = userResult.rows[0];

      // Datos para la plantilla
      const reminderData = {
        title: reminderTitle,
        description: reminderDescription,
        dateTime: reminderDateTime,
        hasTime,
        username: user.username,
      };

      // Renderizar plantillas
      if (!reminderTemplates) {
        throw new Error('Plantillas de correo sin cargar (loadEmailTemplates)');
      }
      const htmlEmail = reminderTemplates.html({
        reminder: reminderData,
        appUrl: getAppUrl(),
      });

      const textEmail = reminderTemplates.text({
        reminder: reminderData,
        appUrl: getAppUrl(),
      });

      // Generar asunto del correo
      const subject = `Recordatorio: ${reminderTitle}`;

      // Configurar el correo
      const mailOptions = {
        from: `"Olympus Scribe" <${mailFrom()}>`,
        to: user.email,
        subject: subject,
        text: textEmail,
        html: htmlEmail,
      };

      // Enviar el correo
      await getTransporter().sendMail(mailOptions);
      return true;
    } catch (error) {
      throw new Error('No se pudo enviar el recordatorio');
    }
  },

  // Nueva función para enviar correos de contacto sin autenticación
  async sendContactEmail(name: string, email: string, message: string): Promise<boolean> {
    try {
      // Sanitizar inputs para prevenir Email Header Injection
      const safeName = name.replace(/[\r\n]/g, ' ').substring(0, 100);
      const safeEmail = email.replace(/[\r\n]/g, '').substring(0, 200);
      const safeMessage = message.replace(/[\r\n]/g, ' ').substring(0, 2000);

      // Construir el asunto y cuerpo del correo
      const subject = `Mensaje de contacto de ${safeName}`;
      const textBody = [
        `Nombre: ${safeName}`,
        `Email: ${safeEmail}`,
        '',
        'Mensaje:',
        safeMessage,
        '',
        'Olympus Scribe',
      ].join('\n');

      // Configurar el correo: sale de MAIL_FROM y llega, como hasta ahora, a EMAIL_USER
      const mailOptions = {
        from: `"Formulario de Contacto" <${mailFrom()}>`,
        to: process.env.EMAIL_USER,
        replyTo: safeEmail, // Para que puedan responder directamente al remitente
        subject: subject,
        text: textBody,
      };

      // Enviar el correo
      await getTransporter().sendMail(mailOptions);
      return true;
    } catch (error) {
      console.error('Error al enviar correo de contacto:');
      return false;
    }
  },

  // Función para enviar correo de recuperación de contraseña
  async sendPasswordResetEmail(
    email: string,
    resetToken: string,
    username: string
  ): Promise<boolean> {
    try {
      const resetLink = getPasswordResetUrl(resetToken);

      const subject = 'Recuperación de contraseña - Olympus Scribe';
      const htmlContent = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Recuperación de contraseña - Olympus Scribe</title>
</head>
<body style="margin: 0; background-color: #f9f9f9; color: #333; font-family: Arial, sans-serif; line-height: 1.6;">
<div style="max-width: 600px; margin: 0 auto; padding: 20px; background-color: #ffffff;">
  <h1 style="color: #6b5200; font-size: 24px;">Recuperación de contraseña</h1>
  <p>Hola ${escapeHtml(username)},</p>
  <p>Has solicitado restablecer tu contraseña.</p>
  <p><a href="${escapeHtml(resetLink)}" style="color: #6b5200;">Restablecer contraseña</a></p>
  <p style="overflow-wrap: anywhere;">${escapeHtml(resetLink)}</p>
  <p>Este enlace expirará en 1 hora.</p>
  <p>Si no solicitaste este cambio, puedes ignorar este correo.</p>
  <p>Saludos,<br>Olympus Scribe</p>
</div>
</body>
</html>`;

      const textContent = [
        'Recuperación de contraseña',
        '',
        `Hola ${username},`,
        '',
        'Has solicitado restablecer tu contraseña. Para crear una nueva contraseña, visita el siguiente enlace:',
        '',
        resetLink,
        '',
        'Este enlace expirará en 1 hora.',
        '',
        'Si no solicitaste este cambio, puedes ignorar este correo.',
        '',
        'Saludos,',
        'Olympus Scribe',
      ].join('\n');

      const mailOptions = {
        from: `"Olympus Scribe" <${mailFrom()}>`,
        to: email,
        subject: subject,
        text: textContent,
        html: htmlContent,
      };

      await getTransporter().sendMail(mailOptions);
      return true;
    } catch (error) {
      throw new Error('No se pudo enviar la recuperación');
    }
  },

  // Aviso de seguridad: alguien con la contraseña ha añadido una passkey a la cuenta
  async sendPasskeyAddedEmail(email: string, username: string): Promise<boolean> {
    try {
      const subject = 'Nueva passkey en tu cuenta - Olympus Scribe';
      const added = 'Se ha añadido una passkey a tu cuenta. Con ella se entra sin contraseña.';
      const warning =
        'Si no has sido tú, cambia la contraseña cuanto antes: al cambiarla se quitan todas las passkeys y se cierran las demás sesiones.';
      const settingsLink = new URL('/settings', getAppUrl()).toString();
      const htmlContent = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; background-color: #f9f9f9; color: #333; font-family: Arial, sans-serif; line-height: 1.6;">
<div style="max-width: 600px; margin: 0 auto; padding: 20px; background-color: #ffffff;">
  <h1 style="color: #6b5200; font-size: 24px;">Nueva passkey en tu cuenta</h1>
  <p>Hola ${escapeHtml(username)},</p>
  <p>${added}</p>
  <p>${warning}</p>
  <p><a href="${escapeHtml(settingsLink)}" style="color: #6b5200;">Abrir Ajustes</a></p>
  <p>Saludos,<br>Olympus Scribe</p>
</div>
</body>
</html>`;
      const textContent = [
        'Nueva passkey en tu cuenta',
        '',
        `Hola ${username},`,
        '',
        added,
        '',
        warning,
        '',
        settingsLink,
        '',
        'Saludos,',
        'Olympus Scribe',
      ].join('\n');

      await getTransporter().sendMail({
        from: `"Olympus Scribe" <${mailFrom()}>`,
        to: email,
        subject,
        text: textContent,
        html: htmlContent,
      });
      return true;
    } catch (error) {
      throw new Error('No se pudo enviar el aviso de passkey');
    }
  },
};
