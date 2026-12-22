import { getErrorCode } from '../utils/errorMessages';
import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { accountService, PendingOwnedGroup } from '../services/accountService';
import { ownershipMessage } from '../services/groupOwnership';
import { isSessionClosedError } from '../services/tokenStore';
export function AccountDeletion({
  userId,
  onDeleted,
}: {
  userId: string;
  onDeleted: () => Promise<void>;
}) {
  const [password, setPassword] = useState(''),
    [confirmation, setConfirmation] = useState('');
  const [groups, setGroups] = useState<PendingOwnedGroup[]>([]),
    [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const failure = (e: unknown) => {
    if (!live.current || isSessionClosedError(e)) return;
    if (axios.isAxiosError(e) && getErrorCode(e) === 'OWNED_GROUPS_PENDING') {
      setGroups(e.response?.data.pendingGroups ?? []);
      setReviewed(true);
      setError('Transfiere o elimina tus grupos antes de dar de baja la cuenta');
    } else setError(ownershipMessage(e));
  };
  const review = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError('');
    setReviewed(false);
    try {
      const r = await accountService.previewDeletion(password);
      if (live.current) {
        setGroups(r.pendingGroups);
        setReviewed(true);
        setConfirmation('');
      }
    } catch (e) {
      failure(e);
    } finally {
      if (live.current) setBusy(false);
    }
  };
  const remove = async () => {
    if (busy || !reviewed || groups.length || confirmation !== 'ELIMINAR') return;
    setBusy(true);
    setError('');
    try {
      await accountService.deleteUserAccount(userId, password);
      if (live.current) await onDeleted();
    } catch (e) {
      failure(e);
    } finally {
      if (live.current) {
        setBusy(false);
        setPassword('');
        setConfirmation('');
      }
    }
  };
  return (
    <section aria-label="Baja de cuenta">
      <h3>Eliminar cuenta</h3>
      <p>
        Se eliminarán tus notas personales, imágenes personales, permisos y sesiones. Tus
        contribuciones e imágenes en grupos de otros miembros se conservarán como «Cuenta
        eliminada», sin tu nombre ni correo. Antes debes transferir o eliminar cada grupo que
        poseas. Eliminar un grupo también elimina el contenido de todos sus miembros.
      </p>
      <label>
        Contraseña actual para la baja
        <input
          className="delete-confirm-input"
          type="password"
          autoComplete="current-password"
          value={password}
          disabled={busy}
          onChange={e => {
            setPassword(e.target.value);
            setReviewed(false);
            setGroups([]);
            setConfirmation('');
          }}
        />
      </label>
      <button
        type="button"
        className="delete-account-button btn-danger"
        disabled={busy || !password}
        onClick={() => void review()}
      >
        Revisar baja de cuenta
      </button>
      {reviewed && groups.length > 0 && (
        <div>
          <p>Transfiere o elimina tus grupos antes de dar de baja la cuenta</p>
          <ul>
            {groups.map(g => (
              <li key={g.id}>
                <a href={'/groups?group=' + encodeURIComponent(g.id)}>
                  Transferir o eliminar {g.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {reviewed && groups.length === 0 && (
        <div className="delete-confirmation">
          <p>
            Esta baja no se puede deshacer. Las contribuciones de grupo se conservarán sin tu
            identidad.
          </p>
          <label>
            Escribe ELIMINAR
            <input
              className="delete-confirm-input"
              aria-describedby="delete-confirm-hint"
              autoComplete="off"
              value={confirmation}
              disabled={busy}
              onChange={e => setConfirmation(e.target.value)}
            />
          </label>
          <p id="delete-confirm-hint">En mayúsculas, tal como aparece aquí.</p>
          <button
            type="button"
            className="delete-account-button btn-danger"
            disabled={busy || confirmation !== 'ELIMINAR' || !password}
            onClick={() => void remove()}
          >
            Confirmar baja de cuenta
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
