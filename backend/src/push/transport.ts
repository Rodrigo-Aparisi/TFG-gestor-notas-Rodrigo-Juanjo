/** A qué aparato se le escribe. Las llaves son suyas: solo él puede leer el aviso. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface PushOptions {
  /** Segundos que el servicio de avisos lo guarda si el aparato está apagado. */
  ttl: number;
  urgency: 'high' | 'normal';
  /** El aviso nuevo sustituye al que aún no se entregó con el mismo tema. Máximo 32 caracteres. */
  topic: string;
}
/** `gone`: el aparato ya no existe para el servicio (desinstalada o permiso retirado). */
export type PushOutcome = 'sent' | 'gone' | 'failed';
export type PushSender = (
  target: PushTarget,
  payload: string,
  options: PushOptions
) => Promise<PushOutcome>;

const TIMEOUT_MS = 10_000;

/**
 * Los servicios de avisos de los navegadores. La dirección la manda el cliente y el servidor le hace
 * una petición: sin esta lista, cualquiera podría apuntarla a la red interna.
 */
const SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^[a-z0-9-]+\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)+push\.apple\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/,
];
export function isPushService(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    SERVICES.some(service => service.test(url.hostname))
  );
}

/**
 * Las llaves que firman los avisos. Sin ellas, o sin una dirección https con la que presentarse a
 * los servicios, los avisos no existen: la aplicación no los ofrece y todo sigue saliendo por correo.
 */
export function pushKeys(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.PUSH_PUBLIC_KEY?.trim();
  const privateKey = process.env.PUSH_PRIVATE_KEY?.trim();
  const app = (process.env.FRONTEND_URL || process.env.APP_URL || '').split(',')[0].trim();
  if (!publicKey || !privateKey || !URL.canParse(app)) {
    return null;
  }
  const { protocol, origin } = new URL(app);
  return protocol === 'https:' ? { publicKey, privateKey, subject: origin } : null;
}

/** Envía un aviso cifrado. Nunca lanza ni deja escrito el error: lleva la dirección del aparato. */
export const sendPush: PushSender = async (target, payload, options) => {
  const keys = pushKeys();
  if (!keys) {
    return 'failed';
  }
  try {
    // Solo se carga al enviar: es un módulo ESM y las pruebas, en CommonJS, no pueden leerlo.
    const { sendNotification } = await import('web-push');
    await sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      payload,
      {
        vapidDetails: keys,
        TTL: Math.max(0, Math.round(options.ttl)),
        urgency: options.urgency,
        topic: options.topic,
        timeout: TIMEOUT_MS,
      }
    );
    return 'sent';
  } catch (error) {
    const status = (error as { statusCode?: unknown }).statusCode;
    return status === 404 || status === 410 ? 'gone' : 'failed';
  }
};
