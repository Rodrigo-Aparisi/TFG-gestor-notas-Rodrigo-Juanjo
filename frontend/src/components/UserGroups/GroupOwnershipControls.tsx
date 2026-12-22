import { useLayerFocus } from '../../hooks/useUIEffects';
import api from '../../services/api';
import toast from 'react-hot-toast';
import React, { useEffect, useRef, useState } from 'react';
import { GroupMember } from '../../types';
import { ActionMenu } from '../ActionMenu';
import { groupOwnership, ownershipMessage } from '../../services/groupOwnership';
import { isSessionClosedError, tokenStore } from '../../services/tokenStore';
import { confirmDialog } from '../../utils/confirmDialog';
type Props = {
  groupId: string;
  isOwner: boolean;
  members: GroupMember[];
  target: string | null;
  onTarget: (id: string | null) => void;
  afterChange: (ownExit?: boolean) => Promise<void>;
  transferRequest?: number;
};
export function GroupOwnershipControls({
  groupId,
  isOwner,
  members,
  target,
  onTarget,
  afterChange,
  transferRequest = 0,
}: Props) {
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false),
    [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const live = useRef(true);
  const currentGroup = useRef({ groupId, isOwner });
  currentGroup.current = { groupId, isOwner };
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    setLeaving(false);
    setDeleting(false);
    setPassword('');
    setError('');
    setConfirmed(false);
  }, [transferRequest]);
  const candidates = members.filter(m => m.role !== 'owner');

  const submit = async () => {
    if (
      busy ||
      !password ||
      (!deleting && !target) ||
      (deleting ? !confirmed : !candidates.some(m => m.user_id === target))
    )
      return;
    setBusy(true);
    setError('');
    try {
      if (deleting) await groupOwnership.remove(groupId, password);
      else if (leaving)
        await api.post(`/user-groups/${groupId}/leave`, { successorId: target, password });
      else await groupOwnership.transfer(groupId, target ?? '', password);
      if (!live.current) return;
      const successor = candidates.find(m => m.user_id === target)?.username;
      toast.success(
        deleting
          ? 'Grupo eliminado'
          : leaving
            ? `Has salido del grupo. Ahora pertenece a ${successor}`
            : `El grupo pertenece ahora a ${successor}`
      );
      await afterChange(deleting || leaving);
      if (live.current) {
        setDeleting(false);
        setLeaving(false);
        onTarget(null);
        setConfirmed(false);
      }
    } catch (e) {
      if (live.current && !isSessionClosedError(e)) setError(ownershipMessage(e));
    } finally {
      if (live.current) {
        setPassword('');
        setBusy(false);
      }
    }
  };
  const leave = async () => {
    setError('');
    if (!isOwner) {
      const epoch = tokenStore.epoch();
      if (
        !(await confirmDialog({
          title: 'Salir del grupo',
          message: '¿Quieres salir de este grupo?',
          confirmText: 'Salir del grupo',
          danger: true,
        })) ||
        epoch !== tokenStore.epoch() ||
        !live.current ||
        currentGroup.current.groupId !== groupId ||
        currentGroup.current.isOwner !== isOwner
      )
        return;
      setBusy(true);
      try {
        await api.post(`/user-groups/${groupId}/leave`, {});
        if (live.current) {
          await afterChange(true);
          toast.success('Has salido del grupo');
        }
      } catch (e) {
        if (live.current) setError(ownershipMessage(e));
      } finally {
        if (live.current) setBusy(false);
      }
    } else if (!candidates.length) {
      setDeleting(true);
      onTarget(null);
    } else {
      setLeaving(true);
      setDeleting(false);
      onTarget(candidates[0].user_id);
    }
  };
  const startTransfer = () => {
    setLeaving(false);
    setDeleting(false);
    onTarget(candidates[0].user_id);
  };
  const startDelete = () => {
    onTarget(null);
    setDeleting(true);
    setConfirmed(false);
  };
  const dialogRef = useRef<HTMLDivElement>(null);
  const close = () => {
    if (busy) return;
    setDeleting(false);
    setLeaving(false);
    onTarget(null);
    setPassword('');
    setError('');
  };
  useLayerFocus(dialogRef, isOwner && Boolean(target || deleting), close);
  return (
    <section aria-label="Propiedad del grupo">
      <ActionMenu
        label="Más acciones del grupo"
        items={[
          ...(isOwner
            ? [
                {
                  label: 'Transferir propiedad',
                  disabled: busy || !candidates.length,
                  onSelect: startTransfer,
                },
              ]
            : []),
          { label: 'Salir del grupo', disabled: busy, onSelect: () => void leave() },
          ...(isOwner
            ? [{ label: 'Eliminar grupo', danger: true, disabled: busy, onSelect: startDelete }]
            : []),
        ]}
      />
      {!isOwner && error && <p role="alert">{error}</p>}
      {isOwner && (target || deleting) && (
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-label={deleting ? 'Eliminar grupo' : 'Transferir propiedad'}
        >
          {deleting ? (
            <p>
              Se eliminarán todas las notas e imágenes de todos los miembros. Esta acción no se
              puede deshacer.
            </p>
          ) : (
            <>
              <p>
                {leaving
                  ? 'Cederás la propiedad y saldrás del grupo.'
                  : 'El nuevo propietario será responsable del grupo. Pasarás a ser administrador.'}
              </p>
              <label>
                Nuevo propietario
                <select value={target ?? ''} onChange={e => onTarget(e.target.value)}>
                  {candidates.map(m => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.username}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            Contraseña actual
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>
          {deleting && (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={e => setConfirmed(e.target.checked)}
              />
              Confirmo que se elimina el contenido de todos los miembros
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button
            type="button"
            disabled={busy || !password || (deleting && !confirmed)}
            onClick={() => void submit()}
          >
            {deleting
              ? 'Confirmar eliminación del grupo'
              : leaving
                ? 'Ceder y salir'
                : 'Confirmar transferencia'}
          </button>
          <button type="button" disabled={busy} onClick={close}>
            Cancelar
          </button>
        </div>
      )}
    </section>
  );
}
