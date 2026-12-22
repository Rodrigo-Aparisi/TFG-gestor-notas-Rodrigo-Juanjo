import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import SaveStatus, { PendingDrafts } from '../SaveStatus';
import { useNoteDrafts } from '../../../hooks/useNoteDrafts';
import { draftStore } from '../../../services/draftStore';

const note = { id: 'n', title: 'Título', content: 'Texto', version: 1 };
beforeEach(() => {
  draftStore.clear();
  draftStore.activate('u');
});
it('ver la otra no reemplaza el texto y requiere una elección', async () => {
  const save = vi.fn().mockRejectedValue({
    response: {
      status: 409,
      data: { error: { code: 'NOTE_CONFLICT' }, note: { ...note, title: 'Ajena', version: 2 } },
    },
  });
  function Harness() {
    const drafts = useNoteDrafts(save);
    return (
      <>
        <input
          aria-label="Título"
          value={drafts.valueOf(note, 'title')}
          onChange={e => drafts.setField(note, 'title', e.target.value)}
          onBlur={() => void drafts.commit(note)}
        />
        <SaveStatus note={note} drafts={drafts} />
      </>
    );
  }
  render(<Harness />);
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Mía' } });
  await act(async () => {
    fireEvent.blur(screen.getByLabelText('Título'));
  });
  fireEvent.click(screen.getByRole('button', { name: 'Ver la otra' }));
  expect(screen.getByDisplayValue('Mía')).toBeInTheDocument();
  expect(screen.getByText('Ajena')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Quedarme con la otra' }));
  expect(screen.getByDisplayValue('Ajena')).toBeInTheDocument();
});
it('el texto sigue disponible para copiar y descartar aunque la tarjeta desaparezca', () => {
  function Editor() {
    const drafts = useNoteDrafts(vi.fn());
    return (
      <button onClick={() => drafts.setField(note, 'content', 'Recuperable')}>Escribir</button>
    );
  }
  const view = render(
    <>
      <Editor />
      <PendingDrafts />
    </>
  );
  fireEvent.click(screen.getByText('Escribir'));
  view.rerender(<PendingDrafts />);
  expect(screen.getByDisplayValue('Recuperable')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Descartar borrador' }));
  expect(draftStore.hasPending()).toBe(false);
});

it('F2 solo ofrece el borrador cuando su tarjeta se desmonta', () => {
  function Card() {
    const drafts = useNoteDrafts(vi.fn());
    return (
      <>
        <input
          aria-label="Editar texto"
          value={drafts.valueOf(note, 'content')}
          onChange={e => drafts.setField(note, 'content', e.target.value)}
        />
        <SaveStatus note={note} drafts={drafts} />
      </>
    );
  }
  const view = render(
    <>
      <Card />
      <PendingDrafts />
    </>
  );
  fireEvent.change(screen.getByLabelText('Editar texto'), { target: { value: 'Pendiente' } });
  expect(screen.queryByText('Texto sin guardar')).toBeNull();
  view.rerender(<PendingDrafts />);
  expect(screen.getByText('Texto sin guardar')).toBeInTheDocument();
  expect(screen.getByLabelText('Contenido del borrador')).toHaveValue('Pendiente');
});
