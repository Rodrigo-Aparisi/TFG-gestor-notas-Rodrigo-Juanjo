import { useState, useEffect, useCallback, useRef } from 'react';
import { confirmDialog } from '../utils/confirmDialog';
import { tokenStore } from '../services/tokenStore';
import { useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { noteService } from '../services/api';
import { newNote } from '../services/newNote';
import { onNotePlaced } from '../services/offline/events';
import { cached, latest } from '../services/offline/phone';
import { useBackOnline } from './usePhone';
import { useKeepFresh } from './useKeepFresh';
import { Group, GroupResponse } from '../types';
import { getFriendlyErrorMessage } from '../utils/errorMessages';

const MAIN: Group = {
  id: 'main',
  name: 'Todas las notas',
  color: '#f1c40f',
  isDefault: true,
  noteIds: [],
};

/** Las carpetas de `account`; sin cuenta todavía (o ya no), no pide nada. */
export function useGroups(account: string | null) {
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [groups, setGroups] = useState<Group[]>([MAIN]);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [newNoteGroup, setNoteNewGroup] = useState({ name: '', color: '#f1c40f' });
  // Al cambiar de cuenta se empieza de cero, antes de pintar nada de la anterior.
  const [owner, setOwner] = useState(account);
  if (owner !== account) {
    setOwner(account);
    setGroups([MAIN]);
    setIsLoading(true);
    setLoadError('');
    setShowGroupModal(false);
    setNoteNewGroup({ name: '', color: '#f1c40f' });
  }
  const activeGroup =
    pathname === '/trash'
      ? 'trash'
      : (pathname === '/notes' && new URLSearchParams(search).get('group')) || 'main';
  const current = useRef({ activeGroup, groups, account, live: true });
  current.current = { activeGroup, groups, account, live: true };
  useEffect(() => {
    current.current.live = true;
    return () => {
      current.current.live = false;
    };
  }, []);
  // Cuenta los cambios hechos aquí: una lista pedida antes de uno de ellos ya no vale.
  const changes = useRef(0);
  const changeGroups = useCallback((update: React.SetStateAction<Group[]>) => {
    changes.current += 1;
    setGroups(update);
  }, []);

  const handleCreateGroup = useCallback(
    async (markedNotes: string[]) => {
      try {
        if (!newNoteGroup.name.trim()) {
          toast.error('Escribe el nombre de la carpeta');
          return;
        }

        const newNoteGroupData = {
          name: newNoteGroup.name.trim(),
          color: newNoteGroup.color || '#f1c40f',
          noteIds: markedNotes,
        };

        const response = await noteService.createGroup(newNoteGroupData);

        if (response && response.group) {
          const formattedGroup: Group = {
            id: response.group.id.toString(),
            name: response.group.name,
            color: response.group.color,
            noteIds: Array.isArray(response.group.note_ids)
              ? response.group.note_ids.filter((id: string | null): id is string => id !== null)
              : [],
            isDefault: false,
          };

          changeGroups(prev => [...prev, formattedGroup]);
          setShowGroupModal(false);
          setNoteNewGroup({ name: '', color: '#f1c40f' });
          toast.success('Carpeta creada');
          return true;
        }
        return false;
      } catch (error) {
        console.error('Error al crear grupo:');
        toast.error(getFriendlyErrorMessage(error, 'No se pudo crear la carpeta'));
        return false;
      }
    },
    [newNoteGroup, changeGroups]
  );

  const handleUpdateGroup = useCallback(
    async (groupId: string, groupData: { name: string; color: string }) => {
      if (!groupData.name.trim()) {
        toast.error('Escribe el nombre de la carpeta');
        return false;
      }
      try {
        const response = await noteService.updateGroup(groupId, groupData);

        if (response && response.group) {
          changeGroups(prev =>
            prev.map(group =>
              group.id === groupId
                ? {
                    ...group,
                    name: response.group.name,
                    color: response.group.color,
                  }
                : group
            )
          );

          toast.success('Carpeta actualizada');
          return true;
        }
        return false;
      } catch (error) {
        console.error('Error al actualizar grupo:');
        toast.error(getFriendlyErrorMessage(error, 'No se pudo actualizar la carpeta'));
        return false;
      }
    },
    [changeGroups]
  );

  /** Órdenes de carpetas que el servidor aún no ha confirmado. */
  const moving = useRef(0);
  const handleMoveGroup = useCallback(
    async (groupId: string, direction: 'up' | 'down') => {
      // Encontrar el grupo y su índice, excluyendo grupos predeterminados como 'main' y 'trash'
      const reorderableGroups = groups.filter(g => !g.isDefault && g.id !== 'trash');
      const groupIndex = reorderableGroups.findIndex(g => g.id === groupId);

      if (groupIndex === -1) return;

      // Determinar la nueva posición
      const newIndex = direction === 'up' ? groupIndex - 1 : groupIndex + 1;

      // Verificar límites
      if (newIndex < 0 || newIndex >= reorderableGroups.length) return;

      // Crear una copia del array de grupos reordenables y reordenar
      const newReorderableGroups = [...reorderableGroups];
      const temp = newReorderableGroups[groupIndex];
      newReorderableGroups[groupIndex] = newReorderableGroups[newIndex];
      newReorderableGroups[newIndex] = temp;

      // Reconstruir el array completo de grupos
      const defaultGroups = groups.filter(g => g.isDefault || g.id === 'trash');
      const newGroups = [
        ...defaultGroups.filter(g => g.id === 'main'),
        ...newReorderableGroups,
        ...defaultGroups.filter(g => g.id === 'trash'),
      ];

      // Actualizar estado local inmediatamente para UI responsiva
      changeGroups(newGroups);

      // Enviar al servidor
      moving.current += 1;
      try {
        // Solo enviar los IDs de los grupos reordenables
        const groupIds = newReorderableGroups.map(g => g.id);

        await noteService.reorderGroups(groupIds);
      } catch (error) {
        console.error('Error al reordenar grupos:');
        toast.error(getFriendlyErrorMessage(error, 'No se pudieron ordenar las carpetas'));

        // Revertir cambios en caso de error
        changeGroups(groups);
      } finally {
        moving.current -= 1;
        // Lo que se pidió mientras se guardaba puede traer el orden de antes.
        changes.current += 1;
      }
    },
    [groups, changeGroups]
  );

  const handleAddNoteToGroup = useCallback(
    async (groupId: string, noteId: string) => {
      try {
        // Verificar si la nota ya está en el grupo
        const group = groups.find(g => g.id === groupId);
        if (group && group.noteIds.includes(noteId)) {
          return true; // Ya está en el grupo, consideramos que fue exitoso
        }

        // Proceder a añadir la nota al grupo
        await noteService.addNoteToGroup(groupId, noteId);

        // Actualizar el estado local
        changeGroups(prev =>
          prev.map(group => {
            if (group.id === groupId && !group.noteIds.includes(noteId)) {
              return {
                ...group,
                noteIds: [...group.noteIds, noteId],
              };
            }
            return group;
          })
        );

        return true;
      } catch {
        console.error('Error al añadir nota al grupo:');
        return false;
      }
    },
    [groups, changeGroups]
  );

  const handleRemoveNoteFromGroup = useCallback(
    async (groupId: string, noteId: string) => {
      try {
        await noteService.removeNoteFromGroup(groupId, noteId);

        // Actualizar el estado local
        changeGroups(prev =>
          prev.map(group => {
            if (group.id === groupId) {
              return {
                ...group,
                noteIds: group.noteIds.filter(id => id !== noteId),
              };
            }
            return group;
          })
        );

        return true;
      } catch {
        console.error('Error al eliminar nota del grupo:');
        return false;
      }
    },
    [changeGroups]
  );

  const removeNoteFromAllGroups = useCallback(
    (noteId: string) => {
      changeGroups(prev =>
        prev.map(group => {
          if (group.noteIds.includes(noteId)) {
            return {
              ...group,
              noteIds: group.noteIds.filter(id => id !== noteId),
            };
          }
          return group;
        })
      );
    },
    [changeGroups]
  );

  const handleDeleteGroup = useCallback(
    async (groupId: string) => {
      const epoch = tokenStore.epoch();
      if (
        (await confirmDialog({
          title: 'Eliminar carpeta',
          message: '¿Eliminar esta carpeta? Sus notas no se borran: siguen en Notas.',
          confirmText: 'Eliminar',
          danger: true,
        })) &&
        epoch === tokenStore.epoch() &&
        current.current.live &&
        current.current.activeGroup === activeGroup &&
        current.current.groups.some(group => group.id === groupId)
      ) {
        try {
          await noteService.deleteGroup(groupId);

          changeGroups(prev => prev.filter(group => group.id !== groupId));
          if (activeGroup === groupId) {
            navigate('/notes');
          }
          toast.success('Carpeta eliminada');
        } catch (error) {
          console.error('Error al eliminar grupo:');
          toast.error(getFriendlyErrorMessage(error, 'No se pudo eliminar la carpeta'));
        }
      }
    },
    [activeGroup, navigate, changeGroups]
  );

  // Cargar grupos. Solo la primera vez enseña que está cargando: después se ponen al día sin avisar.
  // `quiet`: nadie lo ha pedido, así que tampoco dice que ha fallado.
  const request = useRef(0);
  const answered = useRef(0);
  const fetchGroups = useCallback(
    async ({ quiet = false } = {}) => {
      if (!account) return;
      if (quiet && (moving.current || answered.current !== request.current)) return;
      const mine = ++request.current;
      const last = () =>
        current.current.live && current.current.account === account && request.current === mine;
      if (!quiet) setLoadError('');
      for (;;) {
        const epoch = tokenStore.epoch();
        const before = changes.current;
        let loaded: Group[] | null = null;
        try {
          const read = quiet ? latest : cached;
          const response = await read('folders', () => noteService.getGroups());
          loaded = (response?.groups ?? []).map((group: GroupResponse) => ({
            id: group.id.toString(),
            name: group.name,
            color: group.color,
            noteIds: Array.isArray(group.note_ids)
              ? group.note_ids.filter((id): id is string => id !== null)
              : [],
            isDefault: false,
            kind: group.kind,
          }));
        } catch {
          // Se avisa abajo
        }
        if (!last()) return;
        if (quiet && moving.current) {
          answered.current = mine;
          return;
        }
        if (loaded && (epoch !== tokenStore.epoch() || before !== changes.current)) continue;
        answered.current = mine;
        if (loaded) {
          const next = [MAIN, ...loaded];
          setGroups(now => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
          setLoadError('');
        } else if (!quiet) setLoadError('No se pudieron cargar las carpetas');
        setIsLoading(false);
        return;
      }
    },
    [account]
  );
  // Cada página las pone al día: restaurar o borrar notas en otra cambia lo que hay en ellas.
  useEffect(() => {
    void fetchGroups();
  }, [fetchGroups, pathname]);
  useBackOnline(() => void fetchGroups());
  useKeepFresh(() => void fetchGroups({ quiet: true }));
  useEffect(
    () =>
      onNotePlaced((noteId, folder) =>
        changeGroups(previous =>
          previous.map(group =>
            group.id === folder && !group.noteIds.includes(noteId)
              ? { ...group, noteIds: [...group.noteIds, noteId] }
              : group
          )
        )
      ),
    [changeGroups]
  );
  useEffect(
    () =>
      newNote.onDiaryNote(() => {
        if (!current.current.groups.some(group => group.kind === 'diary')) void fetchGroups();
      }),
    [fetchGroups]
  );

  return {
    isLoading,
    loadError,
    fetchGroups,
    groups,
    activeGroup,
    showGroupModal,
    newNoteGroup,
    handleCreateGroup,
    handleDeleteGroup,
    handleMoveGroup,
    setShowGroupModal,
    setNoteNewGroup,
    handleUpdateGroup,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
    removeNoteFromAllGroups,
  };
}
