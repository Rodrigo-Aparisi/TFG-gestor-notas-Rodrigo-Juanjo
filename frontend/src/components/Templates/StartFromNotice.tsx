import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useLocation, useNavigate } from 'react-router-dom';
import { useFolders } from '../../contexts/FoldersContext';
import { useTemplates } from '../../contexts/TemplatesContext';
import { useStartNote } from '../../hooks/useStartNote';
import { questionsOf } from '../../utils/templates';
import { HolesSheet } from './HolesSheet';

/** Empieza una sola nota, aunque el aviso se toque con la app recién abierta y todo por cargar. */
function Start({ id }: { id: string }) {
  const { templates, failed, reload } = useTemplates();
  const { isLoading: foldersLoading } = useFolders();
  const startNote = useStartNote();
  const navigate = useNavigate();
  // Con la app ya abierta, la plantilla puede haber cambiado en otro aparato. Recién abierta, ya
  // se están pidiendo.
  const [fresh, setFresh] = useState(() => !templates && !failed);
  useEffect(() => {
    if (fresh) return;
    let here = true;
    void reload().then(() => here && setFresh(true));
    return () => {
      here = false;
    };
  }, [fresh, reload]);

  // Sin las carpetas, la nota no sabría en cuál va.
  const ready = fresh && (!!templates || failed) && !foldersLoading;
  const template = ready ? templates?.find(item => item.id === id) : undefined;
  const asks = !!template && questionsOf(template).length > 0;
  const leave = () => void navigate('/notes', { replace: true });
  const finished = useRef(false);
  useEffect(() => {
    if (!ready || asks || finished.current) return;
    finished.current = true;
    if (template) return startNote(template, {}, true);
    toast.error(templates ? 'Esa plantilla ya no existe' : 'No se pudieron cargar tus plantillas');
    leave();
  });

  if (!template || !asks) return null;
  return (
    <HolesSheet
      template={template}
      onDone={answers => startNote(template, answers, true)}
      onClose={leave}
    />
  );
}

/** El aviso de una nota que se repite abre `/notes?template=`: la nota sale ya empezada. */
export default function StartFromNotice() {
  const { key, search } = useLocation();
  const id = new URLSearchParams(search).get('template');
  return id ? <Start key={key} id={id} /> : null;
}
