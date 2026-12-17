import { attachmentMetrics, attachmentMetricKeys } from '../attachments/metrics';
import { Inventory } from '../attachments/inventory';
import { readBudget } from '../attachments/budget';
const empty: Inventory = { objects: [], refs: [], totalBytes: 1000000000, freeBytes: 900000000 };
const budget = {
  maxBytes: 800000000,
  reserveBytes: 100000000,
  backupSameDevice: true,
  backupDbBytes: 1000,
};
it('sin configuración mide disco pero no inventa presupuesto ni margen', () => {
  expect(() => readBudget({})).toThrow('presupuesto_sin_configurar');
  const r = attachmentMetrics(empty, null, 2, 1);
  expect(r.capacidad_bytes_libres).toBe(900000000);
  expect(r.bytes_margen_operativo).toBe('no_medido');
  expect(r.presupuesto_configurado).toBe(0);
  expect(r.cuentas_consumo_cero).toBe(2);
});
it('incluye originales, salida, temporales, copia y margen en capacidad', () => {
  const r = attachmentMetrics(empty, budget, 2, 1);
  expect(r.bytes_copia_mismo_dispositivo).toBe(1000);
  expect(r.bytes_temporales_necesarios).toBe(20971520);
  expect(r.bytes_margen_operativo).toBe(100000000);
  expect(r.capacidad_insuficiente).toBe(0);
  expect(attachmentMetrics(empty, { ...budget, maxBytes: 1 }, 2, 1).capacidad_insuficiente).toBe(1);
});
it('solo produce claves cerradas y valores enteros o no medidos', () => {
  const r = attachmentMetrics(empty, budget, 0, 0);
  expect(Object.keys(r).sort()).toEqual([...attachmentMetricKeys].sort());
  expect(
    Object.values(r).every(v => v === 'no_medido' || (Number.isSafeInteger(v) && Number(v) >= 0))
  ).toBe(true);
  expect(JSON.stringify(r)).not.toMatch(/example|\/uploads|SEÑUELO/);
});
it('dos referencias ausentes no son repetición de un objeto físico', () => {
  const refs = [0, 1].map(position => ({
    source: 'notas' as const,
    target: 'nota',
    owner: 'cuenta',
    position,
    raw: '/note-images/missing.png',
    category: 'relativa_admitida' as const,
    relative: 'note-images/missing.png',
    physicalId: 'missing:note-images/missing.png',
    resolution: 'missing' as const,
  }));
  const m = attachmentMetrics({ ...empty, refs }, budget, 1, 0);
  expect(m.local_ausentes).toBe(2);
  expect(m.repeticiones_mismo_elemento).toBe(0);
});
