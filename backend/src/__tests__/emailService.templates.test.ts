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
    ).resolves.toBe(false);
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
