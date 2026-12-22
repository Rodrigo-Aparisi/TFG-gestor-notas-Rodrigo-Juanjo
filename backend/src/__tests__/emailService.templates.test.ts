/**
 * Plantillas de correo cargadas al arrancar y no al importar el módulo (spec A 3.1); remitente
 * MAIL_FROM; el formulario de contacto sigue llegando a EMAIL_USER. nodemailer y la base,
 * simulados.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const sendMail = jest.fn().mockResolvedValue({ messageId: 'm-1' });
jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn(() => ({ sendMail })) },
}));
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

type EmailModule = typeof import('../services/emailService');

/** El módulo recién cargado, con el usuario de la base simulada preparado. */
function freshModule(): EmailModule {
  jest.resetModules();
  const mod: EmailModule = jest.requireActual('../services/emailService');
  const { pool } = jest.requireMock('../database');
  (pool.query as jest.Mock).mockResolvedValue({
    rows: [{ email: 'ana@example.test', username: 'ana' }],
  });
  return mod;
}

const savedMailFrom = process.env.MAIL_FROM;
beforeEach(() => {
  sendMail.mockClear();
  process.env.MAIL_FROM = 'olympus@example.test';
});
afterAll(() => {
  if (savedMailFrom === undefined) {
    delete process.env.MAIL_FROM;
  } else {
    process.env.MAIL_FROM = savedMailFrom;
  }
});

describe('email templates', () => {
  it('importing the module reads no template', () => {
    const spy = jest.spyOn(fs, 'readFileSync');
    freshModule();
    expect(spy.mock.calls.filter(([file]) => String(file).includes('templates'))).toEqual([]);
    spy.mockRestore();
  });

  it('a reminder before loadEmailTemplates is not sent', async () => {
    const mod = freshModule();
    await expect(
      mod.emailService.sendReminderEmail('u-1', 'Dentista', '', new Date())
    ).rejects.toThrow();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('after loadEmailTemplates the reminder is rendered and sent from MAIL_FROM', async () => {
    const mod = freshModule();
    mod.loadEmailTemplates();
    await expect(
      mod.emailService.sendReminderEmail(
        'u-1',
        'Dentista',
        'Revisión',
        new Date(2026, 11, 8, 10, 30)
      )
    ).resolves.toBe(true);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Olympus Scribe" <olympus@example.test>',
        to: 'ana@example.test',
        subject: 'Recordatorio: Dentista',
        html: expect.stringContaining('Dentista'),
        text: expect.stringContaining('Dentista'),
      })
    );
  });

  it('fails at load when a template is missing', () => {
    const mod = freshModule();
    expect(() => mod.loadEmailTemplates('/no/such/templates')).toThrow(
      'Plantilla de correo no válida o ausente (/no/such/templates/reminder.ejs)'
    );
  });

  it('fails at load when a template does not compile', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'templates-'));
    fs.writeFileSync(path.join(dir, 'reminder.ejs'), '<p><%= reminder.title </p>');
    fs.writeFileSync(path.join(dir, 'reminder.txt.ejs'), '<%= reminder.title %>');
    const mod = freshModule();
    expect(() => mod.loadEmailTemplates(dir)).toThrow('Plantilla de correo no válida o ausente');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('contact form', () => {
  it('still goes to EMAIL_USER, whatever MAIL_FROM is; MAIL_FROM is only the sender', async () => {
    const savedUser = process.env.EMAIL_USER;
    process.env.EMAIL_USER = 'buzon@example.test';
    try {
      const mod = freshModule();
      await expect(
        mod.emailService.sendContactEmail('Ana', 'ana@example.test', 'Hola')
      ).resolves.toBe(true);
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: '"Formulario de Contacto" <olympus@example.test>',
          to: 'buzon@example.test',
          replyTo: 'ana@example.test',
        })
      );
    } finally {
      if (savedUser === undefined) {
        delete process.env.EMAIL_USER;
      } else {
        process.env.EMAIL_USER = savedUser;
      }
    }
  });
});

it('sin hora no inventa una hora y SMTP fallido rechaza', async () => {
  const mod = freshModule();
  mod.loadEmailTemplates();
  // El quinto argumento forma parte del contrato nuevo; compatible con el commit rojo.
  const send = mod.emailService.sendReminderEmail as (...args: unknown[]) => Promise<unknown>;
  await send('u-1', 'Día', '', new Date('2026-12-22T12:00:00Z'), false);
  expect(sendMail.mock.calls[0][0].text).not.toContain('HORA:');
  expect(sendMail.mock.calls[0][0].html).not.toContain('Hora:');
  sendMail.mockRejectedValueOnce(new Error('smtp_sintético'));
  await expect(
    mod.emailService.sendPasswordResetEmail('a@example.test', 'token', 'Ana')
  ).rejects.toThrow();
});

describe('correos en castellano firmados por Olympus Scribe', () => {
  it.each(['recuperación', 'recordatorio'])(
    '%s: documento completo, texto sin sangría y datos escapados',
    async kind => {
      const mod = freshModule();
      const savedAppUrl = process.env.APP_URL;
      const appUrl = 'https://scribe.example.test/"&<prueba>';
      const name = '<Ana> & "López"';
      process.env.APP_URL = appUrl;
      try {
        let link: string;
        let subject: string;
        if (kind === 'recuperación') {
          await mod.emailService.sendPasswordResetEmail(
            'ana@example.test',
            'token-sintetico',
            name
          );
          link = 'https://scribe.example.test/reset-password#token=token-sintetico';
          subject = 'Recuperación de contraseña - Olympus Scribe';
        } else {
          const { pool } = jest.requireMock('../database');
          pool.query.mockResolvedValue({ rows: [{ email: 'ana@example.test', username: name }] });
          mod.loadEmailTemplates();
          await mod.emailService.sendReminderEmail(
            'u-1',
            '<Dentista> & revisión',
            '<Detalles> & cuidados',
            new Date('2030-01-01T10:00:00Z')
          );
          link = `${appUrl}/reminders`;
          subject = 'Recordatorio: <Dentista> & revisión';
        }
        const mail = sendMail.mock.calls[0][0];
        expect(mail.html).toMatch(/^<!DOCTYPE html>/i);
        expect(mail.html).toMatch(/<html lang="es">/);
        expect(mail.html).toMatch(
          /<head>[\s\S]*<meta charset="utf-8"\s*\/?>([\s\S]*)<title>.+<\/title>[\s\S]*<\/head>/i
        );
        expect(mail.html).toMatch(/<body[\s>][\s\S]*Olympus Scribe[\s\S]*<\/body>\s*<\/html>\s*$/);
        expect(mail.text).toContain('Olympus Scribe');
        expect(mail.text).not.toMatch(/^[ \t]+\S/m);
        expect(mail).toMatchObject({
          to: 'ana@example.test',
          subject,
          from: '"Olympus Scribe" <olympus@example.test>',
        });
        expect(mail.html).toContain('&lt;Ana&gt; &amp;');
        expect(mail.html).not.toContain(name);
        expect(mail.text).toContain(name);
        expect(mail.text).toContain(link);
        expect(mail.html.replace(/&#34;/g, '&quot;')).toContain(
          `href="${link.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"`
        );
        if (kind === 'recordatorio') {
          expect(mail.html).toContain('<h1>Olympus Scribe</h1>');
          expect(mail.html).not.toContain(`href="${link}"`);
          expect(mail.html).toContain('&lt;Dentista&gt; &amp; revisión');
          expect(mail.html).toContain('&lt;Detalles&gt; &amp; cuidados');
          expect(mail.text).toContain('<Detalles> & cuidados');
        }
      } finally {
        if (savedAppUrl === undefined) {
          delete process.env.APP_URL;
        } else {
          process.env.APP_URL = savedAppUrl;
        }
      }
    }
  );

  it('contacto: texto sin sangría y destino, asunto y respuesta conservados', async () => {
    const savedUser = process.env.EMAIL_USER;
    process.env.EMAIL_USER = 'buzon@example.test';
    try {
      const mod = freshModule();
      await mod.emailService.sendContactEmail('Ana', 'ana@example.test', 'Consulta de prueba');
      expect(sendMail.mock.calls[0][0]).toMatchObject({
        to: 'buzon@example.test',
        replyTo: 'ana@example.test',
        subject: 'Mensaje de contacto de Ana',
        text: 'Nombre: Ana\nEmail: ana@example.test\n\nMensaje:\nConsulta de prueba\n\nOlympus Scribe',
      });
    } finally {
      if (savedUser === undefined) {
        delete process.env.EMAIL_USER;
      } else {
        process.env.EMAIL_USER = savedUser;
      }
    }
  });
});
