import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useTextEditor } from '../useTextEditor';

it.each([false, true])('Tab pasa de largo sin escribir (nota nueva: %s)', isNew => {
  const setNewNote = vi.fn();
  const handleNoteChange = vi.fn();
  function View() {
    const { handleKeyDown } = useTextEditor({ setNewNote, handleNoteChange });
    return <textarea defaultValue="Texto" onKeyDown={e => handleKeyDown(e, 'n', isNew)} />;
  }
  render(<View />);
  // fireEvent devuelve false cuando alguien llama a preventDefault.
  expect(fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab' })).toBe(true);
  expect(setNewNote).not.toHaveBeenCalled();
  expect(handleNoteChange).not.toHaveBeenCalled();
});
