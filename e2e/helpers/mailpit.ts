import { expect, request } from '@playwright/test';

const MAILPIT_API = process.env.MAILPIT_API || 'http://127.0.0.1:18026/api/v1';

interface MailpitMessage {
  ID: string;
  Text: string;
  HTML: string;
}

// Último correo recibido por una dirección, esperando a que llegue
export async function latestMailTo(address: string): Promise<MailpitMessage> {
  const api = await request.newContext({ baseURL: `${MAILPIT_API}/` });
  try {
    let id = '';
    await expect
      .poll(
        async () => {
          const response = await api.get('search', { params: { query: `to:"${address}"` } });
          const body = await response.json();
          id = body.messages?.[0]?.ID ?? '';
          return id;
        },
        { timeout: 30_000 }
      )
      .not.toBe('');
    const message = await api.get(`message/${id}`);
    expect(message.ok()).toBeTruthy();
    return (await message.json()) as MailpitMessage;
  } finally {
    await api.dispose();
  }
}
