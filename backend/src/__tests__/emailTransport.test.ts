import { buildTransportOptions, mailFrom } from '../services/emailTransport';

describe('buildTransportOptions (spec A 3.1)', () => {
  it('keeps the Gmail transport of today when SMTP_HOST is absent', () => {
    expect(
      buildTransportOptions({ EMAIL_USER: 'app@gmail.test', EMAIL_APP_PASSWORD: 'pw' })
    ).toEqual({ service: 'gmail', auth: { user: 'app@gmail.test', pass: 'pw' } });
  });

  it('takes an empty SMTP_HOST as absent', () => {
    expect(buildTransportOptions({ SMTP_HOST: '', EMAIL_USER: 'app@gmail.test' })).toMatchObject({
      service: 'gmail',
    });
  });

  it('uses SMTP_HOST with port 587, no TLS and no auth by default', () => {
    expect(buildTransportOptions({ SMTP_HOST: 'mailpit' })).toEqual({
      host: 'mailpit',
      port: 587,
      secure: false,
    });
  });

  it('uses SMTP_PORT, SMTP_SECURE, SMTP_USER and SMTP_PASS when they are set', () => {
    expect(
      buildTransportOptions({
        SMTP_HOST: 'smtp.example.test',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_USER: 'app',
        SMTP_PASS: 'secret',
      })
    ).toEqual({
      host: 'smtp.example.test',
      port: 465,
      secure: true,
      auth: { user: 'app', pass: 'secret' },
    });
  });

  it.each([
    ['SMTP_PORT must be an integer between 1 and 65535', { SMTP_HOST: 'h', SMTP_PORT: 'abc' }],
    ['SMTP_SECURE must be true or false', { SMTP_HOST: 'h', SMTP_SECURE: 'yes' }],
    ['SMTP_USER and SMTP_PASS go together', { SMTP_HOST: 'h', SMTP_USER: 'app' }],
  ])('rejects with "%s"', (message, env) => {
    expect(() => buildTransportOptions(env)).toThrow(message);
  });
});

describe('mailFrom', () => {
  it('prefers MAIL_FROM', () => {
    expect(mailFrom({ MAIL_FROM: 'olympus@example.test', EMAIL_USER: 'app@gmail.test' })).toBe(
      'olympus@example.test'
    );
  });

  it('falls back to EMAIL_USER', () => {
    expect(mailFrom({ EMAIL_USER: 'app@gmail.test' })).toBe('app@gmail.test');
  });

  it('rejects a MAIL_FROM that is not an address', () => {
    expect(() => mailFrom({ MAIL_FROM: 'olympus' })).toThrow('MAIL_FROM must be an email address');
  });
});
