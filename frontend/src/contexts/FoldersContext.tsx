import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import GroupModal from '../components/Notes/GroupModal';
import { useGroups } from '../hooks/useNoteGroups';
import { Group } from '../types';

type Folders = ReturnType<typeof useGroups> & {
  /** Abre el formulario de una carpeta nueva, sin notas. */
  newFolder: () => void;
  editFolder: (folder: Group) => void;
};

const FoldersContext = createContext<Folders | undefined>(undefined);

interface FoldersProviderProps {
  /** La cuenta con la sesión ya confirmada; `null` mientras no la hay. */
  account: string | null;
  children: React.ReactNode;
}

/** Las carpetas, para la barra de navegación (en todas las páginas) y para las notas. */
export function FoldersProvider({ account, children }: FoldersProviderProps) {
  const folders = useGroups(account);
  const { handleCreateGroup, handleUpdateGroup, newNoteGroup, setNoteNewGroup } = folders;
  const [form, setForm] = useState<{ account: string | null; folder?: Group } | null>(null);

  const newFolder = useCallback(() => {
    setNoteNewGroup({ name: '', color: '#f1c40f' });
    setForm({ account });
  }, [account, setNoteNewGroup]);
  const editFolder = useCallback(
    (folder: Group) => {
      setNoteNewGroup({ name: folder.name, color: folder.color });
      setForm({ account, folder });
    },
    [account, setNoteNewGroup]
  );
  const close = () => {
    setForm(null);
    setNoteNewGroup({ name: '', color: '#f1c40f' });
  };
  const save = async () => {
    const saved = form?.folder
      ? await handleUpdateGroup(form.folder.id, newNoteGroup)
      : await handleCreateGroup([]);
    if (saved) close();
  };

  const value = useMemo(
    () => ({ ...folders, newFolder, editFolder }),
    [folders, newFolder, editFolder]
  );
  return (
    <FoldersContext.Provider value={value}>
      {children}
      {form && form.account === account && (
        <GroupModal
          isEdit={!!form.folder}
          group={form.folder}
          newGroup={newNoteGroup}
          setNewGroup={setNoteNewGroup}
          onClose={close}
          onCreateGroup={() => void save()}
        />
      )}
    </FoldersContext.Provider>
  );
}

export const useFolders = (): Folders => {
  const context = useContext(FoldersContext);
  if (!context) throw new Error('useFolders must be used within a FoldersProvider');
  return context;
};
