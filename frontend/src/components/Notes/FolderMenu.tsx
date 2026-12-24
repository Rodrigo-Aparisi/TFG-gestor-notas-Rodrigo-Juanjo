import { useFolders } from '../../contexts/FoldersContext';
import { Group } from '../../types';
import { ActionMenu } from '../ActionMenu';

/** Las carpetas del usuario, sin los apartados fijos. */
export const ownFolders = (groups: Group[]) =>
  groups.filter(group => !group.isDefault && group.id !== 'trash');

/** Las acciones de una carpeta: editarla, moverla de sitio o eliminarla. */
export function FolderMenu({ folder }: { folder: Group }) {
  const { groups, editFolder, handleMoveGroup, handleDeleteGroup } = useFolders();
  const own = ownFolders(groups);
  const index = own.findIndex(group => group.id === folder.id);
  return (
    <ActionMenu
      label={`Acciones de ${folder.name}`}
      items={[
        { label: 'Editar carpeta', onSelect: () => editFolder(folder) },
        ...(index > 0
          ? [{ label: 'Mover hacia arriba', onSelect: () => handleMoveGroup(folder.id, 'up') }]
          : []),
        ...(index < own.length - 1
          ? [{ label: 'Mover hacia abajo', onSelect: () => handleMoveGroup(folder.id, 'down') }]
          : []),
        // Diario la lleva el servidor: es donde van las notas del día.
        ...(folder.kind === 'diary'
          ? []
          : [
              {
                label: 'Eliminar carpeta',
                danger: true,
                onSelect: () => handleDeleteGroup(folder.id),
              },
            ]),
      ]}
    />
  );
}
