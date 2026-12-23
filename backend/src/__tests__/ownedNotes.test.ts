import { PoolClient } from 'pg';
import { Request, Response } from 'express';
import { assertOwnedNotes } from '../utils/ownedNotes';
import { NoteGroupController } from '../controllers/note/NoteGroupController';
import { pool } from '../database';
jest.mock('../database', () => ({ pool: { connect: jest.fn(), query: jest.fn() } }));
it('rechaza mezcla propia y ajena', async () => {
  const query = jest.fn().mockResolvedValue({ rows: [{ id: 'a' }] });
  await expect(
    assertOwnedNotes({ query } as unknown as PoolClient, 'u', ['a', 'b'])
  ).rejects.toMatchObject({ statusCode: 400 });
});
it('rechaza duplicados sin consultar', async () => {
  const query = jest.fn();
  await expect(
    assertOwnedNotes({ query } as unknown as PoolClient, 'u', ['a', 'a'])
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(query).not.toHaveBeenCalled();
});
it('acepta conjunto propio y vacío', async () => {
  const query = jest.fn().mockResolvedValue({ rows: [{ id: 'a' }, { id: 'b' }] });
  const client = { query } as unknown as PoolClient;
  await expect(assertOwnedNotes(client, 'u', ['a', 'b'])).resolves.toBeUndefined();
  await expect(assertOwnedNotes(client, 'u', [])).resolves.toBeUndefined();
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).toContain('FOR UPDATE');
  expect(query.mock.calls[0][1]).toEqual([['a', 'b'], 'u']);
});
it.each(['createGroup', 'addNoteToGroup'] as const)(
  'no inserta asociaciones ajenas en %s',
  async method => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM notes')) {
        return { rows: [] };
      }
      if (sql.includes('MAX(position)')) {
        return { rows: [{ max_position: 0 }] };
      }
      // Ninguna otra carpeta lleva ese nombre.
      if (sql.includes('lower(btrim(name))')) {
        return { rows: [] };
      }
      return { rows: [{ id: 1 }] };
    });
    const release = jest.fn();
    (pool.connect as jest.Mock).mockResolvedValue({ query, release });
    (pool.query as jest.Mock).mockImplementation(query);
    const next = jest.fn();
    const req = {
      user: { id: 'u' },
      body: { name: 'Grupo', color: '#ffc600', noteIds: ['ajena'], groupId: 1, noteId: 'ajena' },
    };
    await new NoteGroupController()[method](
      req as unknown as Request,
      { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response,
      next
    );
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO note_group'))).toBe(false);
    expect(query).toHaveBeenCalledWith('ROLLBACK');
    expect(release).toHaveBeenCalledTimes(1);
  }
);
