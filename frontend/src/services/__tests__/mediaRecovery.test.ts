import { beforeEach, expect, it, vi } from 'vitest';
import { createMediaRecovery } from '../mediaRecovery';
let code: string, revision: string, epoch: number;
const check = vi.fn(),
  refresh = vi.fn();
let recover: ReturnType<typeof createMediaRecovery>;
beforeEach(() => {
  code = 'VALID';
  revision = 'v1';
  epoch = 1;
  check.mockImplementation(async () => code);
  refresh.mockImplementation(async () => {
    revision = 'v2';
  });
  recover = createMediaRecovery({ check, refresh, revision: () => revision, epoch: () => epoch });
});
it('sesión válida no renueva por permiso denegado', async () => {
  expect(await recover()).toBe(false);
  expect(check).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();
});
it.each(['MISSING', 'EXPIRED'])('%s renueva por el coordinador', async value => {
  code = value;
  expect(await recover()).toBe(true);
  expect(refresh).toHaveBeenCalledWith('v1');
});
it('revocada no renueva', async () => {
  code = 'CLOSED';
  expect(await recover()).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});
it('503 no inicia refresh', async () => {
  code = 'UNAVAILABLE';
  expect(await recover()).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});
it('errores simultáneos comparten comprobación y renovación', async () => {
  code = 'EXPIRED';
  expect(await Promise.all([recover(), recover(), recover()])).toEqual([true, true, true]);
  expect(check).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});
it('cambio de cuenta invalida respuesta tardía', async () => {
  check.mockImplementation(async () => {
    epoch = 2;
    return 'EXPIRED';
  });
  expect(await recover()).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});
it('fallo de renovación no produce otro ciclo', async () => {
  code = 'EXPIRED';
  refresh.mockRejectedValue(new Error('sintetico'));
  expect(await recover()).toBe(false);
  expect(refresh).toHaveBeenCalledTimes(1);
});
