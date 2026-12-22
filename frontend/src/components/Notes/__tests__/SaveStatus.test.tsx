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

describe('aviso de guardado', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function Card({ save }: { save: () => Promise<typeof note> }) {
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
  const saveAs = async (title: string) => {
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: title } });
    await act(async () => {
      fireEvent.blur(screen.getByLabelText('Título'));
    });
  };
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it('"Guardado" se va a los 2 segundos y vuelve con cada guardado', async () => {
    const save = vi
      .fn()
      .mockResolvedValueOnce({ ...note, title: 'Uno', version: 2 })
      .mockResolvedValueOnce({ ...note, title: 'Dos', version: 3 });
    render(<Card save={save} />);
    await saveAs('Uno');
    wait(1900);
    expect(screen.getByText('Guardado')).toBeInTheDocument();
    wait(200);
    expect(screen.queryByText('Guardado')).toBeNull();

    await saveAs('Dos');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
    wait(2100);
    expect(screen.queryByText('Guardado')).toBeNull();
  });

  it('los 2 segundos no vuelven a empezar si la tarjeta se monta de nuevo', async () => {
    const save = vi.fn().mockResolvedValue({ ...note, title: 'Uno', version: 2 });
    const first = render(<Card save={save} />);
    await saveAs('Uno');
    wait(1500);
    first.unmount();
    const second = render(<Card save={save} />);
    expect(screen.getByText('Guardado')).toBeInTheDocument();
    wait(600);
    expect(screen.queryByText('Guardado')).toBeNull();
    second.unmount();
    render(<Card save={save} />);
    expect(screen.queryByText('Guardado')).toBeNull();
  });

  it('un cambio de hora del equipo no alarga el aviso', async () => {
    const save = vi.fn().mockResolvedValue({ ...note, title: 'Uno', version: 2 });
    const first = render(<Card save={save} />);
    await saveAs('Uno');
    vi.setSystemTime(Date.now() - 3_600_000);
    first.unmount();
    render(<Card save={save} />);
    wait(2100);
    expect(screen.queryByText('Guardado')).toBeNull();
  });

  it('un error de guardado se queda hasta que se resuelve', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error('sin red'))
      .mockResolvedValueOnce({ ...note, title: 'Uno', version: 2 });
    render(<Card save={save} />);
    await saveAs('Uno');
    wait(60_000);
    expect(screen.getByRole('alert')).toHaveTextContent('No se ha guardado');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });
});
