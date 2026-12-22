import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import GroupModal from '../GroupModal';
it('N10 cambiar color no devuelve el foco al nombre', () => {
  function View() {
    const [newGroup, setNewGroup] = useState({ name: 'Grupo', color: '#ffffff' });
    return (
      <GroupModal
        newGroup={newGroup}
        setNewGroup={setNewGroup}
        onClose={() => {}}
        onCreateGroup={vi.fn()}
      />
    );
  }
  const { container } = render(<View />);
  const color = container.querySelector('input[type=color]') as HTMLInputElement;
  color.focus();
  fireEvent.change(color, { target: { value: '#000000' } });
  expect(color).toHaveFocus();
  expect(screen.getByDisplayValue('Grupo')).not.toHaveFocus();
});
