import React, { useRef } from 'react';
import { useNoteTitle } from '../hooks/useTextareaResize';

interface NoteTitleProps {
  value: string;
  focused: boolean;
  /** Sin esta función, el título solo se lee */
  onChange?: (title: string) => void;
  onBlur?: () => void;
  /** El título no tiene saltos de línea: Enter puede llevar al texto */
  onEnter?: () => void;
}

/** Título de una nota: crece para verse entero, pero es una sola línea de texto. */
export function NoteTitle({ value, focused, onChange, onBlur, onEnter }: NoteTitleProps) {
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
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (!event.ctrlKey && !event.metaKey) onEnter?.();
      }}
      onBlur={onBlur}
      onClick={event => event.stopPropagation()}
    />
  );
}
