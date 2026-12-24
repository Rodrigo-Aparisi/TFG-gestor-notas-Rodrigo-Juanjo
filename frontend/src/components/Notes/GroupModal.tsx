import { confirmDialog } from '../../utils/confirmDialog';
import { tokenStore } from '../../services/tokenStore';
import { useLayerFocus } from '../../hooks/useUIEffects';
import React, { useEffect, useRef } from 'react';
import { DialogBackdrop } from '../Dialog';
import type { Group } from '../../types';

interface GroupModalProps {
  isEdit?: boolean;
  group?: Pick<Group, 'id' | 'name' | 'color' | 'kind'>;
  newGroup: { name: string; color: string };
  setNewGroup: React.Dispatch<React.SetStateAction<{ name: string; color: string }>>;
  onClose: () => void;
  onCreateGroup: () => void;
  onUpdateGroup?: (groupId: string) => void;
}

const GroupModal: React.FC<GroupModalProps> = ({
  isEdit = false,
  group,
  newGroup,
  setNewGroup,
  onClose,
  onCreateGroup,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const isDiary = group?.kind === 'diary';

  // Asegurarnos de que los datos iniciales se establezcan correctamente
  useEffect(() => {
    if (isEdit && group) {
      setNewGroup({
        name: group.name,
        color: group.color,
      });
    }
  }, [isEdit, group, setNewGroup]);

  const draft = useRef<typeof newGroup | null>(newGroup);
  draft.current = newGroup;
  useEffect(() => {
    draft.current = newGroup;
    return () => {
      draft.current = null;
    };
  }, [newGroup]);
  const close = async () => {
    const epoch = tokenStore.epoch();
    const changed = isEdit
      ? newGroup.name !== group?.name || newGroup.color !== group?.color
      : Boolean(newGroup.name.trim());
    if (
      changed &&
      !(await confirmDialog({
        title: 'Descartar cambios',
        message: '¿Descartar los cambios de la carpeta? Se perderá lo que has escrito.',
        confirmText: 'Descartar',
        danger: true,
      }))
    )
      return;
    if (draft.current !== newGroup || epoch !== tokenStore.epoch()) return;
    onClose();
  };
  useLayerFocus(modalRef, true, () => void close());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateGroup(); // Esta función ahora maneja tanto creación como actualización
  };

  return (
    <DialogBackdrop className="folder-dialog" onClose={() => void close()}>
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="group-modal-title"
        ref={modalRef}
        tabIndex={-1}
      >
        <h2 id="group-modal-title">{isEdit ? 'Editar carpeta' : 'Nueva carpeta'}</h2>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="group-name">Nombre de la carpeta</label>
            <input
              id="group-name"
              ref={firstInputRef}
              data-autofocus
              type="text"
              value={newGroup.name}
              onChange={e => setNewGroup(prev => ({ ...prev, name: e.target.value }))}
              placeholder="Por ejemplo, Recetas"
              readOnly={isDiary}
              aria-describedby={isDiary ? 'group-name-help' : undefined}
            />
            {isDiary && (
              <p id="group-name-help">
                Aquí van tus notas de cada día. Solo se le puede cambiar el color.
              </p>
            )}
          </div>
          <div className="form-group">
            <label htmlFor="group-color">Color de la carpeta</label>
            <input
              id="group-color"
              type="color"
              value={newGroup.color}
              onChange={e => setNewGroup(prev => ({ ...prev, color: e.target.value }))}
            />
          </div>
          <div className="modal-actions">
            <button type="button" onClick={() => void close()}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary">
              {isEdit ? 'Guardar cambios' : 'Crear carpeta'}
            </button>
          </div>
        </form>
      </div>
    </DialogBackdrop>
  );
};

export default GroupModal;
