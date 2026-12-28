import { Fragment } from 'react';
import { useNoteLinks } from '../hooks/useNoteLinks';
import { usePeople } from '../hooks/usePeople';
import { readLine, Segment } from '../utils/noteMarkdown';
import { personClass, personText } from './Notes/personLook';
import '../styles/noteLinks.css';

const styled = ({ text, bold, italic, link, image, person }: Segment, index: number) => {
  if (image)
    return (
      <span key={index} className="note-picture-name">
        {text}
      </span>
    );
  if (person)
    return (
      <span key={index} className={personClass(person)}>
        {personText(person)}
      </span>
    );
  const words = link ? <span className={`note-link ${link.state}`}>{text}</span> : text;
  const inner = italic ? <em>{words}</em> : words;
  return <Fragment key={index}>{bold ? <strong>{inner}</strong> : inner}</Fragment>;
};

/** El texto de una nota para leerlo, sin sus marcas. Los saltos de línea los pone quien lo contiene (`pre-wrap`). */
export function FormattedText({ text }: { text: string }) {
  useNoteLinks();
  usePeople();
  return (
    <>
      {text.split('\n').map((line, index) => {
        const { level, mark, parts } = readLine(line);
        return (
          <Fragment key={index}>
            {index > 0 && '\n'}
            {mark}
            {level ? (
              <strong>
                {parts.map((part, at) => styled({ ...part, bold: false, italic: false }, at))}
              </strong>
            ) : (
              parts.map(styled)
            )}
          </Fragment>
        );
      })}
    </>
  );
}
