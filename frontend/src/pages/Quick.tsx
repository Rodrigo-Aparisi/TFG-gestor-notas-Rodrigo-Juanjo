import { useEffect, useRef, useState } from 'react';
import { FaArrowLeft, FaCheck, FaMobileAlt } from 'react-icons/fa';
import { useLocation, useNavigate } from 'react-router-dom';
import SaveStatus from '../components/Notes/SaveStatus';
import { useFolders } from '../contexts/FoldersContext';
import { useAutosave } from '../hooks/useAutosave';
import { INBOX, useNoteFolders } from '../hooks/useNoteFolders';
import { useNotes } from '../hooks/useNotes';
import { useOffline } from '../hooks/usePhone';
import { newNoteId } from '../services/draftStore';
import { phone } from '../services/offline/phone';
import { notesRestored } from '../services/undoTrash';
import { blankNote } from '../utils/blankNote';
import '../styles/inbox.css';

/** Los accesos del icono de Android: escribir y salir. Lo escrito va a la bandeja. */
export default function Quick() {
  const { search } = useLocation();
  return <Writer key={search} list={new URLSearchParams(search).has('list')} />;
}

const BOX = /^\s*[-*] \[[ xX]\] ?/;
const asList = (text: string) =>
  text
    .split('\n')
    .map(line => line.replace(BOX, '').trim())
    .filter(Boolean)
    .map(line => `- [ ] ${line}`)
    .join('\n');

function Writer({ list }: { list: boolean }) {
  const navigate = useNavigate();
  const offline = useOffline();
  const [id] = useState(newNoteId);
  const [blank] = useState(() => blankNote(id));
  const [text, setText] = useState('');
  const { groups, handleAddNoteToGroup, handleRemoveNoteFromGroup } = useFolders();
  const { placeCreated } = useNoteFolders({
    openId: id,
    folderId: INBOX,
    groups,
    add: handleAddNoteToGroup,
    remove: handleRemoveNoteFromGroup,
    onNewFolder: () => undefined,
  });
  const { notes, drafts, closing } = useNotes((newId, note, queued) => {
    void placeCreated(newId, note, queued).then(() => {
      // Sin copia en el teléfono, la bandeja que ya esté abierta no se entera sola.
      if (phone.state().mode !== 'on') notesRestored();
    });
  });

  const note = notes.find(item => item.id === drafts.idOf(id)) ?? blank;
  const { save, change } = useAutosave(note, drafts, closing);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);

  const write = (value: string) => {
    setText(value);
    const content = list ? asList(value) : value;
    if (list) change('title', content ? 'Lista rápida' : '');
    change('content', content);
  };

  return (
    <div className="capture-page quick-page">
      <div className="quick-head">
        <button
          type="button"
          aria-label="Volver"
          onClick={() => navigate('/notes?group=inbox', { replace: true })}
        >
          <FaArrowLeft aria-hidden />
        </button>
        <h1 role="status">
          {offline ? <FaMobileAlt aria-hidden /> : <FaCheck aria-hidden />}
          {list ? 'Lista rápida, a la bandeja' : 'Nota rápida, a la bandeja'}
        </h1>
      </div>
      <SaveStatus note={note} drafts={drafts} />
      <textarea
        ref={field}
        aria-label="Texto"
        placeholder={list ? 'Una cosa por línea...' : 'Escribe y sal. Se guarda solo.'}
        value={text}
        onChange={event => write(event.target.value)}
        onBlur={() => void save()}
      />
    </div>
  );
}
