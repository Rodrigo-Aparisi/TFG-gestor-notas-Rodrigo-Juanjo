import { NextFunction, Request, Response } from 'express';
import { PoolClient } from 'pg';
import { AttachmentError } from '../../attachments/repository';
import { attachmentRepository } from '../../attachments/runtime';
import { codedError } from '../../middleware/errorHandler';
import { BodyRequest } from '../../middleware/validate';
import { groupNoteRow } from '../../services/groupOperations';
import {
  NoteTarget,
  listVersions,
  noteConflict,
  readVersion,
  restoreVersion,
} from '../../services/noteHistory';
import { withTransaction } from '../../utils/db';
import { lockOwnNote } from '../../utils/noteLocks';
import * as schema_operations from '../../validation/schemas/operations.schema';

type Work<T> = (c: PoolClient, target: NoteTarget) => Promise<T>;

/** Solo quien la creó ve el historial de una nota propia, y no mientras está en la papelera. */
const ownNote = <T>(req: Request, work: Work<T>): Promise<T> =>
  withTransaction(async c => {
    await lockOwnNote(c, req.user!.id, req.params.id, 'active');
    return work(c, { kind: 'personal', id: req.params.id });
  });

/** En un grupo lo ve quien puede editar la nota. */
const groupNote = <T>(req: Request, work: Work<T>): Promise<T> => {
  const repo = attachmentRepository();
  const { id: groupId, noteId: id } = req.params;
  return repo.tx(async c => {
    await repo.target(c, req.user!.id, { kind: 'group', groupId, id });
    return work(c, { kind: 'group', id });
  });
};

const currentNote = async (c: PoolClient, target: NoteTarget) =>
  target.kind === 'group'
    ? groupNoteRow(c, target.id)
    : (await c.query('SELECT * FROM notes WHERE id=$1', [target.id])).rows[0];

/** Las tres operaciones del historial, iguales para una nota propia y para una de grupo. */
const historyHandlers = (open: typeof ownNote) => {
  const handler =
    (run: (req: Request, res: Response) => Promise<void>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        await run(req, res);
      } catch (error) {
        if (error instanceof AttachmentError) {
          res.status(error.status).json(codedError(error.code));
          return;
        }
        next(error);
      }
    };
  return {
    list: handler(async (req, res) => {
      res.json(await open(req, listVersions));
    }),
    read: handler(async (req, res) => {
      res.json(await open(req, (c, target) => readVersion(c, target, req.params.versionId)));
    }),
    restore: handler(
      async (req: BodyRequest<typeof schema_operations.restoreVersionBody>, res: Response) => {
        const outcome = await open(req, async (c, target) => {
          const { version } = req.body;
          const done = await restoreVersion(c, target, req.user!.id, req.params.versionId, version);
          return { ...done, note: await currentNote(c, target) };
        });
        if (outcome.conflict) {
          res.status(409).json(noteConflict(outcome.note));
          return;
        }
        res.json({ note: outcome.note, replaced: outcome.replaced });
      }
    ),
  };
};

export const ownNoteHistory = historyHandlers(ownNote);
export const groupNoteHistory = historyHandlers(groupNote);
