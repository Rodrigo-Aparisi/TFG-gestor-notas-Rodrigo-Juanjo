import { useId, useMemo } from 'react';
import { FaExclamationTriangle } from 'react-icons/fa';
import type { NoteNow, NoteText, Proposal } from '../../services/proposals';
import { ChangeLine, chosenText, placeChange } from '../../utils/changeLines';
import { noteTitle } from '../../utils/noteTitle';
import { FormattedText } from '../FormattedText';
import { ChangeLines, ChangeToggle } from './ChangeLines';
import { Drafts, useDraft } from './decisions';
import { ReviewFrame } from './ReviewFrame';
import { TextFields } from './TextFields';

/** Escrito a mano, y la versión de la nota que se tenía delante al empezar. */
type Typed = NoteText & { version: number };

/** Lo que la persona lleva decidido, y la nota de ahora si un choque la ha traído. */
interface Seen {
  now?: NoteNow;
  choices: ReadonlyMap<string, boolean>;
  written?: Typed;
}

const TITLE = 'title';

/**
 * Un cambio en una nota, colocado sobre su texto de ahora. Se guarda siempre el texto que se ve
 * aquí, entero: el servidor nunca mezcla nada por su cuenta.
 */
export function ReviewChange({ proposal, drafts }: { proposal: Proposal; drafts: Drafts }) {
  const base = proposal.base!;
  const nowId = useId();
  const [seen, setSeen] = useDraft<Seen>(drafts, proposal.id, () => ({ choices: new Map() }));
  const { choices, written } = seen;
  const listed: NoteNow = {
    id: '',
    title: proposal.note?.title ?? base.title,
    content: proposal.note?.content ?? base.content,
    version: proposal.note?.version ?? base.version,
  };
  // La lista puede ir por detrás de lo que contestó un choque.
  const now = seen.now && seen.now.version > listed.version ? seen.now : listed;
  const setWritten = (text: Typed) => setSeen({ ...seen, written: text });

  const proposed: NoteText = { title: proposal.title, content: proposal.content ?? '' };
  const lines = useMemo(
    () => placeChange(base.content, proposal.content ?? '', now.content, base.read),
    [base, proposal.content, now.content]
  );
  const typed = written ?? (lines ? undefined : { ...proposed, version: now.version });

  const newTitle = proposed.title !== base.title && proposed.title !== now.title;
  const titleOn = newTitle && (choices.get(TITLE) ?? (base.read && base.title === now.title));
  const chosen = (line: ChangeLine) => choices.get(line.id) ?? line.on;
  const choose = (id: string, on: boolean) =>
    setSeen({ ...seen, choices: new Map(choices).set(id, on) });
  const result: NoteText = typed ?? {
    title: titleOn ? proposed.title : now.title,
    content: chosenText(lines!, chosen),
  };

  const changed = result.title !== now.title || result.content !== now.content;
  const empty = !result.title.trim() && !result.content.trim();
  const toggles = (lines ?? []).filter(({ kind }) => kind !== 'same');
  const all = toggles.every(chosen) && titleOn === newTitle;
  const nothing = !typed && !toggles.length && !newTitle;
  const moved =
    now.version !== base.version &&
    (!base.read || base.title !== now.title || base.content !== now.content);
  const beside = !!typed && (moved || !lines || typed.version !== now.version);
  const trashed = !!proposal.note?.trashed;

  let accept = all || nothing ? 'Aceptar' : 'Aceptar lo elegido';
  if (typed) accept = beside ? 'Guardar mi texto' : 'Aceptar';

  return (
    <ReviewFrame
      proposal={proposal}
      title={noteTitle(now)}
      accept={accept}
      body={
        changed && !empty && !trashed
          ? { version: now.version, title: result.title, content: result.content }
          : undefined
      }
      onConflict={note => {
        // Lo apagado sigue apagado; lo encendido puede no encajar ya en el texto nuevo.
        const off = new Map([...choices].filter(([, on]) => !on));
        setSeen({ ...seen, now: note, choices: off });
      }}
    >
      {trashed && (
        <div className="proposal-box proposal-warning">
          <FaExclamationTriangle aria-hidden />
          <p>
            <b>Esta nota está en la papelera</b>
            Recupérala para poder aceptar el cambio.
          </p>
        </div>
      )}
      {moved && (
        <div className="proposal-box proposal-warning">
          <FaExclamationTriangle aria-hidden />
          <p>
            <b>
              {base.read
                ? `${proposal.group ? 'Han' : 'Has'} cambiado esta nota después`
                : 'La nota ya había cambiado cuando lo pidió'}
            </b>
            {typed && 'Lo que guardes sustituye al texto de ahora, que tienes debajo.'}
            {!typed &&
              (base.read
                ? `${proposal.group ? 'Esos' : 'Tus'} cambios se quedan. Lo que ya no encaja sale apagado.`
                : 'No se sabe qué líneas son tuyas, así que las que saldrían están apagadas.')}
          </p>
        </div>
      )}
      {typed ? (
        <>
          {!lines && (
            <p className="proposal-hint">
              Hay demasiados cambios para verlos línea a línea: este es el texto que propone.
            </p>
          )}
          <TextFields
            text={typed}
            onChange={text => setWritten({ ...text, version: typed.version })}
          />
          {beside && (
            <section aria-labelledby={nowId} className="proposal-now">
              <h2 id={nowId}>Así está la nota ahora</h2>
              {now.title && <b>{now.title}</b>}
              <div>
                <FormattedText text={now.content} />
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <p className="proposal-hint">
            {nothing
              ? 'La nota ya está así: no queda nada que cambiar.'
              : 'Toca una línea de color para dejarla fuera.'}
          </p>
          {newTitle && (
            <ChangeToggle
              kind="in"
              label="Título nuevo"
              text={proposed.title || 'sin título'}
              on={titleOn}
              onToggle={() => choose(TITLE, !titleOn)}
            />
          )}
          <ChangeLines
            lines={lines!}
            chosen={chosen}
            onToggle={line => choose(line.id, !chosen(line))}
          />
          <button
            type="button"
            className="btn"
            onClick={() => setWritten({ ...result, version: now.version })}
          >
            Escribirlo a mano
          </button>
        </>
      )}
    </ReviewFrame>
  );
}
