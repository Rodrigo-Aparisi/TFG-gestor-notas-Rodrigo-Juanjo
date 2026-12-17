import { Inventory } from './inventory';
export interface Budget {
  maxBytes: number;
  reserveBytes: number;
  backupSameDevice: boolean;
  backupDbBytes: number;
}
export function readBudget(env: NodeJS.ProcessEnv): Budget {
  const integer = (name: string, positive = false) => {
    const raw = env[name];
    if (!raw || !/^\d+$/.test(raw)) {
      throw new Error('presupuesto_sin_configurar');
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0)) {
      throw new Error('presupuesto_invalido');
    }
    return value;
  };
  const same = env.ATTACHMENTS_BACKUP_SAME_DEVICE;
  if (same !== 'true' && same !== 'false') {
    throw new Error('presupuesto_sin_configurar');
  }
  return {
    maxBytes: integer('ATTACHMENTS_BUDGET_BYTES', true),
    reserveBytes: integer('ATTACHMENTS_FREE_RESERVE_BYTES'),
    backupSameDevice: same === 'true',
    backupDbBytes: same === 'true' ? integer('ATTACHMENTS_BACKUP_DB_BYTES') : 0,
  };
}
export function capacity(i: Inventory, b: Budget, quarantined: ReadonlySet<string> = new Set()) {
  const originals = i.objects.reduce((n, o) => n + o.bytes, 0);
  const canonical = i.objects.reduce(
    (n, o) => n + (quarantined.has(o.physicalId) ? 0 : o.inspection?.outputBytes || 0),
    0
  );
  const temporary = 20971520;
  const backup = b.backupSameDevice ? originals + b.backupDbBytes : 0;
  const additions = canonical + temporary + backup;
  return {
    originals,
    canonical,
    temporary,
    backup,
    required: originals + additions,
    fits: originals + additions <= b.maxBytes && i.freeBytes - additions >= b.reserveBytes,
  };
}
