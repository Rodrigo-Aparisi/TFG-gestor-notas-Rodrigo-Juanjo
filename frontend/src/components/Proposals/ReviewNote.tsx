import { useState } from 'react';
import type { NoteText, Proposal } from '../../services/proposals';
import { noteTitle } from '../../utils/noteTitle';
import { FormattedText } from '../FormattedText';
import { Drafts, useDraft } from './decisions';
import { ReviewFrame } from './ReviewFrame';
import { TextFields } from './TextFields';

/** Una nota nueva: se guarda como viene o como la deje la persona. */
export function ReviewNote({ proposal, drafts }: { proposal: Proposal; drafts: Drafts }) {
  const [typed, setTyped] = useDraft<NoteText | undefined>(drafts, proposal.id, () => undefined);
  const [folder, setFolder] = useState(proposal.folder);
  const proposed = { title: proposal.title, content: proposal.content ?? '' };
  const empty = !!typed && !typed.title.trim() && !typed.content.trim();
  return (
    <ReviewFrame
      proposal={proposal}
      title={noteTitle(proposed)}
      accept="Guardar la nota"
      body={empty ? undefined : { ...typed, folderId: folder?.id ?? null }}
      onFolderGone={() => setFolder(null)}
    >
      {typed ? (
        <TextFields text={typed} onChange={setTyped} />
      ) : (
        <>
          <div className="proposal-text">
            <FormattedText text={proposed.content} />
          </div>
          <button type="button" className="btn" onClick={() => setTyped(proposed)}>
            Cambiar
          </button>
        </>
      )}
      <p className="proposal-row">
        <span>Carpeta</span>
        {folder?.name ?? 'Sin carpeta'}
      </p>
    </ReviewFrame>
  );
}
