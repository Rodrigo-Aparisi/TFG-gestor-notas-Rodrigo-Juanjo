import { act, fireEvent, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';

/** El cuadro donde se escribe la nota. */
export const noteText = () => screen.getByLabelText('Contenido de la nota');
const view = () => EditorView.findFromDOM(noteText())!;
/** Lo que se guarda: el texto con sus marcas. */
export const noteValue = () => view().state.doc.toString();
export const noteCursor = () => view().state.selection.main.head;

/** Cambia el texto entero, como al pegarlo encima. */
export const writeNote = (text: string) =>
  act(() => {
    const { state } = view();
    view().dispatch({ changes: { from: 0, to: state.doc.length, insert: text } });
  });
/** Escribe donde está el cursor. */
export const typeInNote = (text: string) =>
  act(() => view().dispatch(view().state.replaceSelection(text), { userEvent: 'input.type' }));
export const selectInNote = (anchor: number, head = anchor) =>
  act(() => view().dispatch({ selection: { anchor, head } }));
const codes: Record<string, number> = { Enter: 13, Backspace: 8 };
export const pressInNote = (key: string, more: { ctrlKey?: boolean; shiftKey?: boolean } = {}) =>
  fireEvent.keyDown(noteText(), {
    key,
    keyCode: codes[key] ?? key.toUpperCase().charCodeAt(0),
    ...more,
  });
