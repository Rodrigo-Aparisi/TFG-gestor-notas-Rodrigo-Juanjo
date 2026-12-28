import React, { useMemo } from 'react';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import type { VersionText } from '../../services/noteHistory';
import { nameImages, nameLinks } from '../../utils/noteMarkdown';
import { textDiff } from '../../utils/textDiff';
import { FormattedText } from '../FormattedText';
import '../../styles/noteHistory.css';

/** Los cambios se marcan sobre lo que se lee: un enlace, con el nombre de su nota. */
const marked = (changes: ReturnType<typeof textDiff>) =>
  changes?.map(({ added, removed, value }, index) => {
    if (added) return <ins key={index}>{value}</ins>;
    if (removed) return <del key={index}>{value}</del>;
    return <React.Fragment key={index}>{value}</React.Fragment>;
  });

/** Para comparar dos versiones: con nombres en lugar de ids. */
const readable = (content: string) => nameLinks(nameImages(content));

/** Un texto con lo que entró y lo que salió respecto al de antes, si lo hay. */
export function ChangedText({ now, before }: { now: VersionText; before: VersionText | null }) {
  const title = useMemo(() => before && marked(textDiff(before.title, now.title)), [before, now]);
  const links = useNoteLinks();
  const content = useMemo(
    () => before && marked(textDiff(readable(before.content), readable(now.content))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- los nombres cambian con `links`
    [before, now, links]
  );
  return (
    <>
      {before && !(title && content) && (
        <p className="history-note">Hay demasiados cambios para marcarlos: así quedó el texto.</p>
      )}
      {(now.title || before?.title) && <p className="history-title">{title ?? now.title}</p>}
      <div className="history-content">{content ?? <FormattedText text={now.content} />}</div>
      {!before && !now.title && !now.content && <p className="history-note">Nota vacía</p>}
    </>
  );
}
