import type { NoteText } from '../../services/proposals';

/** El título y el texto entero, para dejarlos como se quiera. */
export function TextFields({
  text: { title, content },
  onChange,
  labels = ['Título', 'Texto'],
  rows = 12,
}: {
  text: NoteText;
  onChange: (text: NoteText) => void;
  labels?: [string, string];
  rows?: number;
}) {
  return (
    <>
      <label className="proposal-field">
        {labels[0]}
        <input
          type="text"
          value={title}
          maxLength={200}
          onChange={event => onChange({ title: event.target.value, content })}
        />
      </label>
      <label className="proposal-field">
        {labels[1]}
        <textarea
          rows={rows}
          value={content}
          onChange={event => onChange({ title, content: event.target.value })}
        />
      </label>
    </>
  );
}
