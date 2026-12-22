import React, { useRef } from 'react';
import { useNoteTitle } from '../hooks/useTextareaResize';

interface NoteTitleProps {
  value: string;
  focused: boolean;
  /** Sin esta función, el título solo se lee */
  onChange?: (title: string) => void;
  onBlur?: () => void;
}

/** Título de una nota: crece para verse entero, pero es una sola línea de texto. */
export function NoteTitle({ value, focused, onChange, onBlur }: NoteTitleProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useNoteTitle(ref, value, focused);
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label="Título de la nota"
      placeholder="Título"
      className="note-title-input"
      value={value}
      readOnly={!onChange}
      onChange={event => onChange?.(event.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
      }}
      onBlur={onBlur}
      onClick={event => event.stopPropagation()}
    />
  );
}
