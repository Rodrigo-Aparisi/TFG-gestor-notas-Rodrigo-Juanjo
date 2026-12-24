import type { Group } from '../types';

/**
 * Las carpetas en las que se puede poner una nota: las del usuario menos Diario, que es solo de
 * las notas del día y la lleva el servidor.
 */
export const choosableFolders = (groups: Group[]) =>
  groups.filter(group => !group.isDefault && group.id !== 'trash' && group.kind !== 'diary');
