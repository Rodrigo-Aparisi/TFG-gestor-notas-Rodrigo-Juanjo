import { Fragment } from 'react';
import { readLine, Segment } from '../utils/noteMarkdown';

const styled = ({ text, bold, italic }: Segment, index: number) => {
  const inner = italic ? <em>{text}</em> : text;
  return <Fragment key={index}>{bold ? <strong>{inner}</strong> : inner}</Fragment>;
};

/** El texto de una nota para leerlo, sin sus marcas. Los saltos de línea los pone quien lo contiene (`pre-wrap`). */
export function FormattedText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, index) => {
        const { level, mark, parts } = readLine(line);
        return (
          <Fragment key={index}>
            {index > 0 && '\n'}
            {mark}
            {level ? <strong>{parts.map(part => part.text).join('')}</strong> : parts.map(styled)}
          </Fragment>
        );
      })}
    </>
  );
}
