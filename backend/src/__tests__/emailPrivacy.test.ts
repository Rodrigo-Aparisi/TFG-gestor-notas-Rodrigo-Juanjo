import { emailService, loadEmailTemplates } from '../services/emailService';
import { pool } from '../database';
import nodemailer from 'nodemailer';
import ejs from 'ejs';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail: jest.fn().mockResolvedValue({}) })),
}));
// El transporte se crea con el primer correo y el módulo lo guarda; clearMocks borra
// mock.results entre tests, así que su sendMail se recuerda la primera vez que se lee.
let sendMail: jest.Mock | undefined;
const sender = (): jest.Mock =>
  (sendMail ??= (nodemailer.createTransport as jest.Mock).mock.results[0].value.sendMail);
it('escapa HTML de reset y mantiene el texto plano', async () => {
  const name = '<img src=x onerror=alert(1)> & "Ana"';
  await emailService.sendPasswordResetEmail('b@example.test', 'a'.repeat(80), name);
  const mail = sender().mock.calls[0][0];
  expect(mail.html).not.toContain('<img src=x');
  expect(mail.html).toContain('&lt;img');
  expect(mail.text).toContain(name);
  expect(mail.html).toContain('/reset-password#token=');
});
it('el aviso de passkey escapa el nombre y dice qué hacer si no has sido tú', async () => {
  const name = '<img src=x onerror=alert(1)> & "Ana"';
  await emailService.sendPasskeyAddedEmail('b@example.test', name);
  const mail = sender().mock.calls[0][0];
  expect(mail.to).toBe('b@example.test');
  expect(mail.html).not.toContain('<img src=x');
  expect(mail.html).toContain('&lt;img');
  expect(mail.text).toContain(name);
  expect(mail.text).toContain('cambia la contraseña');
});
it('el aviso de cambio de correo va a la dirección dada y dice qué hacer si no has sido tú', async () => {
  await emailService.sendEmailChangedEmail('antiguo@example.test');
  const mail = sender().mock.calls[0][0];
  expect(mail.to).toBe('antiguo@example.test');
  for (const body of [mail.text, mail.html]) {
    expect(body).toContain('Si no has sido tú');
    expect(body).toContain('formulario de contacto');
  }
});
it('plantillas reciben únicamente reminder y appUrl', async () => {
  (pool.query as jest.Mock).mockResolvedValue({
    rows: [{ email: 'b@example.test', username: '<Ana>&' }],
  });
  // Las plantillas se compilan al cargarlas: cada una anota las claves que recibe.
  const seen: string[][] = [];
  const compile = ejs.compile;
  const spy = jest.spyOn(ejs, 'compile').mockImplementation(((
    template: string,
    options?: ejs.Options
  ) => {
    const render = compile(template, options) as ejs.TemplateFunction;
    return (data?: ejs.Data) => {
      seen.push(Object.keys(data ?? {}).sort());
      return render(data);
    };
  }) as unknown as typeof ejs.compile);
  try {
    loadEmailTemplates();
    await emailService.sendReminderEmail(
      'u',
      '<Título>&',
      '<Contenido>&',
      new Date('2030-01-01T10:00:00Z')
    );
    expect(seen).toEqual([
      ['appUrl', 'reminder'],
      ['appUrl', 'reminder'],
    ]);
    const mail = sender().mock.calls[sender().mock.calls.length - 1][0];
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
    expect(mail.text).toContain('Olympus Scribe. Todos los derechos reservados.');
  } finally {
    spy.mockRestore();
  }
});
