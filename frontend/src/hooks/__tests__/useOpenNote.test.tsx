import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { useOpenNote } from '../useOpenNote';

const start = (...entries: string[]) =>
  renderHook(() => ({ note: useOpenNote(), location: useLocation(), go: useNavigate() }), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        {children}
      </MemoryRouter>
    ),
  }).result;
type Hook = ReturnType<typeof start>;
const url = (hook: Hook) => hook.current.location.pathname + hook.current.location.search;

describe('la nota abierta vive en la dirección', () => {
  it('abrir conserva la carpeta y "atrás" cierra la nota sin salir de Notas', () => {
    const hook = start('/reminders', '/notes?group=g1');
    act(() => hook.current.note.open('n1'));
    expect(url(hook)).toBe('/notes?group=g1&note=n1');
    expect(hook.current.note.id).toBe('n1');
    act(() => hook.current.go(-1));
    expect(url(hook)).toBe('/notes?group=g1');
    expect(hook.current.note.id).toBeNull();
  });

  it('pasar de una nota a otra no llena el historial', () => {
    const hook = start('/reminders', '/notes');
    act(() => hook.current.note.open('n1'));
    act(() => hook.current.note.open('n2'));
    act(() => hook.current.note.close());
    expect(url(hook)).toBe('/notes');
    act(() => hook.current.go(-1));
    expect(url(hook)).toBe('/reminders');
  });

  it('cerrar dos veces seguidas no sale de la página', () => {
    const hook = start('/reminders', '/notes');
    act(() => hook.current.note.open('n1'));
    act(() => {
      hook.current.note.close();
      hook.current.note.close();
    });
    expect(url(hook)).toBe('/notes');
  });

  it('una nota abierta por su enlace se cierra quedándose en Notas', () => {
    const hook = start('/reminders', '/notes?group=g1&note=n1');
    act(() => hook.current.note.close());
    expect(url(hook)).toBe('/notes?group=g1');
    act(() => hook.current.go(-1));
    expect(url(hook)).toBe('/reminders');
  });

  it('una nota nueva pasa a su id definitivo sin cambiar de editor', () => {
    const hook = start('/notes');
    act(() => hook.current.note.create());
    const provisional = hook.current.note.id as string;
    expect(provisional).toMatch(/^new:/);
    const { key } = hook.current.note;
    act(() => hook.current.note.rename(provisional, 'n9'));
    expect(url(hook)).toBe('/notes?note=n9');
    expect(hook.current.note.key).toBe(key);
    act(() => hook.current.note.close());
    expect(url(hook)).toBe('/notes');
  });

  it('si al crearse ya hay otra nota abierta, no la cambia', () => {
    const hook = start('/notes');
    act(() => hook.current.note.create());
    const provisional = hook.current.note.id as string;
    act(() => hook.current.note.open('n2'));
    act(() => hook.current.note.rename(provisional, 'n9'));
    expect(hook.current.note.id).toBe('n2');
  });

  it('si se está cerrando cuando el servidor la crea, no se vuelve a abrir', () => {
    const hook = start('/reminders', '/notes');
    act(() => hook.current.note.create());
    const provisional = hook.current.note.id as string;
    act(() => {
      hook.current.note.close();
      hook.current.note.rename(provisional, 'n9');
    });
    expect(url(hook)).toBe('/notes');
  });
});

describe('seguir enlaces', () => {
  it('"atrás" vuelve a la nota que tenía el enlace y cerrar las cierra todas', () => {
    const hook = start('/reminders', '/notes?group=g1');
    act(() => hook.current.note.open('a'));
    act(() => hook.current.note.follow('b'));
    act(() => hook.current.note.follow('b'));
    act(() => hook.current.note.follow('c'));
    act(() => hook.current.go(-1));
    expect(url(hook)).toBe('/notes?group=g1&note=b');
    act(() => hook.current.note.follow('a'));
    act(() => hook.current.note.close());
    expect(url(hook)).toBe('/notes?group=g1');
    act(() => hook.current.go(-1));
    expect(url(hook)).toBe('/reminders');
  });

  it('desde una nota abierta por su dirección, cerrar no sale de Notas', () => {
    const hook = start('/reminders', '/notes?group=g1&note=a');
    act(() => hook.current.note.follow('b'));
    act(() => hook.current.note.follow('c'));
    act(() => hook.current.note.close());
    expect(url(hook)).toBe('/notes?group=g1');
    expect(hook.current.note.id).toBeNull();
    // Ninguna de las que se han cerrado queda detrás.
    act(() => hook.current.go(-1));
    expect(url(hook)).toBe('/reminders');
  });
});
