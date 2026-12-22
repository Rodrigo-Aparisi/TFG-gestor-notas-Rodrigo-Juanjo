import NoteColumns from './NoteColumns';

/** Huecos grises mientras llegan las notas: en las mismas columnas en las que saldrán. */
export default function NotesSkeleton() {
  return (
    <NoteColumns>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="note-card-skeleton motion-safe:animate-pulse" aria-hidden="true" />
      ))}
    </NoteColumns>
  );
}
