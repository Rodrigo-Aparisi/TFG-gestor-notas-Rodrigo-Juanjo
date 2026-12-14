import { emailService } from '../services/emailService';
import { pool } from '../database';
import nodemailer from 'nodemailer';
import ejs from 'ejs';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail: jest.fn().mockResolvedValue({}) })),
}));
const sender = (nodemailer.createTransport as jest.Mock).mock.results[0].value.sendMail;
it('escapa HTML de reset y mantiene el texto plano', async () => {
  const name = '<img src=x onerror=alert(1)> & "Ana"';
  await emailService.sendPasswordResetEmail('b@example.test', 'a'.repeat(80), name);
  const mail = sender.mock.calls[0][0];
  expect(mail.html).not.toContain('<img src=x');
  expect(mail.html).toContain('&lt;img');
  expect(mail.text).toContain(name);
  expect(mail.html).toContain('/reset-password#token=');
});
it('plantillas reciben únicamente reminder y appUrl', async () => {
  (pool.query as jest.Mock).mockResolvedValue({
    rows: [{ email: 'b@example.test', username: '<Ana>&' }],
  });
  const spy = jest.spyOn(ejs, 'render');
  try {
    await emailService.sendReminderEmail(
      'u',
      '<Título>&',
      '<Contenido>&',
      new Date('2030-01-01T10:00:00Z')
    );
    for (const call of spy.mock.calls)
      expect(Object.keys(call[1]!).sort()).toEqual(['appUrl', 'reminder']);
    const mail = sender.mock.calls[sender.mock.calls.length - 1][0];
    expect(mail.html).toContain('&lt;Título&gt;&amp;');
    expect(mail.text).toContain('<Título>&');
    expect(mail.text).not.toContain('&lt;');
    expect(mail.text).toContain('Te recordamos que tienes un recordatorio próximamente:');
    expect(mail.text).toContain('martes, 1 de enero de 2030');
    expect(mail.text).toContain('DESCRIPCIÓN:');
    expect(mail.text).toContain('<Contenido>&');
    expect(mail.text).toContain(
      'Este es un mensaje automático, por favor no respondas a este correo.'
    );
    expect(mail.text).toContain('Tu Aplicación de Recordatorios. Todos los derechos reservados.');
  } finally {
    spy.mockRestore();
  }
});
