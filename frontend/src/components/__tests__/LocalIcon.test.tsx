import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { afterEach, it, expect } from 'vitest';
import { LocalIcon } from '../LocalIcon';
afterEach(cleanup);
it('los iconos de todos los menús son SVG locales y decorativos', () => {
  for (const name of [
    'sticky-note',
    'tasks',
    'calendar',
    'lock',
    'sync',
    'palette',
    'share-alt',
    'star',
    'user-circle',
    'envelope',
    'phone',
    'map-marker-alt',
    'check-circle',
    'thumbtack',
    'download',
    'list-ul',
    'list-ol',
    'image',
    'chevron-left',
    'chevron-right',
    'times',
    'plus',
    'calendar-alt',
    'edit',
    'arrow-up',
    'arrow-down',
    'search',
    'list',
    'file-export',
    'file-pdf',
    'file-alt',
    'layer-group',
    'folder-plus',
    'folder-minus',
    'trash',
  ]) {
    const view = render(<LocalIcon className={'fas fa-' + name} />);
    expect(view.container.querySelector('svg')).not.toBeNull();
    expect(view.container.querySelector('i')?.getAttribute('aria-hidden')).toBe('true');
    expect(view.container.querySelector('img,link,script,use')).toBeNull();
    view.unmount();
  }
});
it('el sentido de ordenación cambia sin depender de una fuente de iconos', () => {
  const view = render(<LocalIcon className="fas fa-arrow-up" />);
  const before = view.container.innerHTML;
  view.rerender(<LocalIcon className="fas fa-arrow-down" />);
  expect(view.container.innerHTML).not.toBe(before);
});
