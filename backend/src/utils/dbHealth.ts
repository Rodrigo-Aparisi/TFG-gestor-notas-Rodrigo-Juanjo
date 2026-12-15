/** Lo único que la salud necesita de un cliente de pg sacado del pool. */
export interface HealthClient {
  query(text: string): Promise<unknown>;
  /** `release(true)`: el pool lo cierra y lo descarta en lugar de guardarlo. */
  release(destroy?: boolean): void;
}

/** Lo único que la salud necesita del pool de pg. */
export interface HealthPool {
  connect(): Promise<HealthClient>;
}

export type DbFailureReason = 'timeout' | 'connection_refused' | 'authentication' | 'other';

/** Solo salen categorías: los mensajes de pg pueden contener datos de conexión. */
export function classifyDbFailure(error: unknown): DbFailureReason {
  if (!error || typeof error !== 'object') {
    return 'other';
  }
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (
    code === 'ETIMEDOUT' ||
    message === 'timeout expired' ||
    message === 'timeout exceeded when trying to connect'
  ) {
    return 'timeout';
  }
  if (code === 'ECONNREFUSED') {
    return 'connection_refused';
  }
  if (typeof code === 'string' && /^28[A-Z0-9]{3}$/.test(code)) {
    return 'authentication';
  }
  return 'other';
}

export class DatabaseUnavailableError extends Error {
  constructor(
    attempts: number,
    public readonly reason: DbFailureReason
  ) {
    super(`La base de datos no responde tras ${attempts} intentos: ${reason}`);
  }
}

/**
 * Conexión y `SELECT 1` con tiempo límite (spec A 3.1, K-21). Nunca lanza: devuelve si la base
 * respondió y pasa el motivo del fallo a `onError`. Una consulta que no vuelve no se puede
 * cancelar, así que su conexión se descarta (`release(true)`) en lugar de quedar sacada del pool
 * para siempre; la que llega después del límite se descarta al llegar. Una conexión que no
 * termina de abrirse la corta el pool a los PG_CONN_TIMEOUT ms (dbConfig.ts).
 */
export async function checkDatabase(
  pool: HealthPool,
  timeoutMs: number,
  onError?: (reason: DbFailureReason) => void
): Promise<boolean> {
  let client: HealthClient | undefined;
  let finished = false;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('timeout expired')), timeoutMs);
  });
  const check = async (): Promise<void> => {
    const connected = await pool.connect();
    if (finished) {
      connected.release(true);
      return;
    }
    client = connected;
    await connected.query('SELECT 1');
  };
  let ok = false;
  try {
    await Promise.race([check(), timeout]);
    ok = true;
  } catch (error) {
    onError?.(classifyDbFailure(error));
  } finally {
    finished = true;
    clearTimeout(timer);
    if (ok) {
      client?.release();
    } else {
      client?.release(true);
    }
  }
  return ok;
}

export interface WaitOptions {
  attempts: number;
  delayMs: number;
  timeoutMs: number;
  onRetry?: (attempt: number, reason: DbFailureReason) => void;
}

/** Reintenta `checkDatabase`; si la base no responde en ningún intento, lanza con el último motivo. */
export async function waitForDatabase(pool: HealthPool, options: WaitOptions): Promise<void> {
  let reason: DbFailureReason = 'other';
  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    const ok = await checkDatabase(pool, options.timeoutMs, r => {
      reason = r;
    });
    if (ok) {
      return;
    }
    if (attempt < options.attempts) {
      options.onRetry?.(attempt, reason);
      await new Promise(resolve => setTimeout(resolve, options.delayMs));
    }
  }
  throw new DatabaseUnavailableError(options.attempts, reason);
}

/**
 * Espera a `close` como mucho `timeoutMs`: el cierre antes de salir con error no puede dejar el
 * proceso esperando a una conexión colgada. Devuelve si terminó bien a tiempo.
 */
export async function closeWithin(close: () => Promise<void>, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<boolean>(resolve => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([
      close().then(
        () => true,
        () => false
      ),
      limit,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
