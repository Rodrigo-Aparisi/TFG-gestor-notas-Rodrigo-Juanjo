import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installApp } from '../../services/installApp';
import QuickCapture from '../QuickCapture';

const open = (installed: boolean, way: 'apple' | 'menu') => {
  vi.spyOn(installApp, 'installed').mockReturnValue(installed);
  vi.spyOn(installApp, 'way').mockReturnValue(way);
  render(
    <MemoryRouter initialEntries={['/quick-capture']}>
      <Routes>
        <Route path="/quick-capture" element={<QuickCapture />} />
        <Route path="/notes" element={<p>La bandeja</p>} />
      </Routes>
    </MemoryRouter>
  );
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Captura rápida', () => {
  it('instalada en Android, dice que ya sale en Compartir', () => {
    open(true, 'menu');
    expect(screen.getByText('Olympus sale en Compartir')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
  });

  it('sin instalar, no lo promete y enseña cómo instalarla', async () => {
    open(false, 'menu');
    expect(screen.queryByText('Olympus sale en Compartir')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Instalar' }));
    expect(screen.getByRole('dialog', { name: 'Instalar Olympus' })).toBeInTheDocument();
  });

  it('en iPhone, aunque esté instalada, explica copiar y pegar', async () => {
    open(true, 'apple');
    expect(screen.queryByText('Olympus sale en Compartir')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver la bandeja' }));
    expect(screen.getByText('La bandeja')).toBeInTheDocument();
  });
});
