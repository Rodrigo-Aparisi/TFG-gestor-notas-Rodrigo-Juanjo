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
  onError?: (reason: string) => void
): Promise<boolean> {
  let client: HealthClient | undefined;
  let finished = false;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`sin respuesta en ${timeoutMs} ms`)), timeoutMs);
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
    onError?.(error instanceof Error ? error.message : String(error));
  } finally {
    finished = true;
    clearTimeout(timer);
    if (ok) client?.release();
    else client?.release(true);
  }
  return ok;
}

export interface WaitOptions {
  attempts: number;
  delayMs: number;
  timeoutMs: number;
  onRetry?: (attempt: number, reason: string) => void;
}

/** Reintenta `checkDatabase`; si la base no responde en ningún intento, lanza con el último motivo. */
export async function waitForDatabase(pool: HealthPool, options: WaitOptions): Promise<void> {
  let reason = '';
  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    const ok = await checkDatabase(pool, options.timeoutMs, r => {
      reason = r;
    });
    if (ok) return;
    if (attempt < options.attempts) {
      options.onRetry?.(attempt, reason);
      await new Promise(resolve => setTimeout(resolve, options.delayMs));
    }
  }
  throw new Error(`La base de datos no responde tras ${options.attempts} intentos: ${reason}`);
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
