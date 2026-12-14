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
    reminderDateTime: Date
  ): Promise<boolean> {
    try {
      // Obtener información del usuario
      const userResult = await pool.query('SELECT email, username FROM users WHERE id = $1', [
        userId,
      ]);

      if (userResult.rows.length === 0 || !userResult.rows[0].email) {
        logger.error('Usuario no encontrado o sin correo electrónico');
        return false;
      }

      const user = userResult.rows[0];

      // Datos para la plantilla
      const reminderData = {
        title: reminderTitle,
        description: reminderDescription,
        dateTime: reminderDateTime,
        hasTime: reminderDateTime.getHours() !== 0 || reminderDateTime.getMinutes() !== 0,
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
      console.error('Error al enviar correo de recordatorio:');
      return false;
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
      const textBody = `
        Nombre: ${safeName}
        Email: ${safeEmail}

        Mensaje:
        ${safeMessage}
      `;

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
      const htmlContent = `<div>
  <h2>Recuperación de contraseña</h2>
  <p>Hola ${escapeHtml(username)},</p>
  <p>Has solicitado restablecer tu contraseña.</p>
  <p><a href="${escapeHtml(resetLink)}">Restablecer contraseña</a></p>
  <p>${escapeHtml(resetLink)}</p>
  <p>Este enlace expirará en 1 hora.</p>
  <p>Si no solicitaste este cambio, puedes ignorar este correo.</p>
</div>`;

      const textContent = `
        Recuperación de contraseña
        
        Hola ${username},
        
        Has solicitado restablecer tu contraseña. Para crear una nueva contraseña, visita el siguiente enlace:
        
        ${resetLink}
        
        Este enlace expirará en 1 hora.
        
        Si no solicitaste este cambio, puedes ignorar este correo.
        
        Saludos,
        Equipo de Olympus Scribe
      `;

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
      console.error('Error al enviar correo de recuperación:');
      return false;
    }
  },
};
