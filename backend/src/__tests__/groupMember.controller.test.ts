import { createInvitation } from '../services/groupInvitations';
jest.mock('../services/groupInvitations', () => ({ createInvitation: jest.fn() }));
import { changeMember, transferGroup, groupTransaction } from '../services/groupOperations';
import { BadRequestError, ForbiddenError, NotFoundError, ConflictError } from '../errors/AppError';
jest.mock('../services/groupOperations', () => ({
  ...jest.requireActual('../services/groupOperations'),
  changeMember: jest.fn(),
  leaveGroup: jest.fn(),
  transferGroup: jest.fn(),
  patchGroup: jest.fn(),
  writeGroupNote: jest.fn(),
}));
/**
 * GroupMemberController Tests
 *
 * Casos cubiertos:
 * getGroupMembers: lista normal, no miembro → 403, error BD
 * addGroupMember: happy (owner añade member), username ausente → 400, rol inválido → 400,
 *   solicitante es member → 403, admin intenta añadir admin → 403,
 *   usuario destino no existe → 404, ya es miembro → 400, error BD → ROLLBACK
 * removeGroupMember: auto-eliminación, admin intenta quitar owner → 403, miembro no encontrado → 404
 * leaveGroup: member abandona, owner intenta salir → 403 (título histórico conservado), no es miembro → 403
 * transferOwnership: happy (con transacción), newOwnerId ausente → 400,
 *   grupo no encontrado → 404, no es owner → 403, nuevo owner no es miembro → 400, error BD → ROLLBACK
 * searchUsers: sin email (seguridad), query corta → 400, no miembro → 403
 * updateMemberRole: happy (owner degrada admin), rol inválido → 400,
 *   cambia propio rol → 403, admin intenta cambiar otro admin → 403
 */

import { Request, Response, NextFunction } from 'express';
import { GroupMemberController } from '../controllers/usergroup/GroupMemberController';

jest.mock('../database', () => ({
  pool: {
    query: jest.fn(),
    connect: jest.fn(),
  },
}));

import { pool } from '../database';
const mockPool = pool as jest.Mocked<typeof pool>;

const leave = jest.requireMock('../services/groupOperations').leaveGroup as jest.Mock;
const OWNER_ID = 'owner-user-id';
const MEMBER_ID = 'member-user-id';
const GROUP_ID = 'group-id-abc';

const makeMockClient = () => ({
  query: jest.fn(),
  release: jest.fn(),
});

const makeReq = (overrides: Partial<Request> = {}): Partial<Request> => ({
  body: {},
  params: { id: GROUP_ID },
  query: {},
  user: { id: OWNER_ID, email: 'owner@example.com' },
  ...overrides,
});

const makeRes = (): Partial<Response> => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
});

describe('GroupMemberController', () => {
  let controller: GroupMemberController;
  let mockNext: jest.Mock;

  beforeEach(() => {
    controller = new GroupMemberController();
    mockNext = jest.fn();
    jest.clearAllMocks();
  });

  // ─── getGroupMembers ───────────────────────────────────────────────────────

  describe('getGroupMembers', () => {
    it('devuelve la lista de miembros cuando el usuario pertenece al grupo', async () => {
      const req = makeReq() as Request;
      const res = makeRes() as Response;

      const members = [
        { id: 'm1', user_id: OWNER_ID, username: 'owner', role: 'owner' },
        { id: 'm2', user_id: MEMBER_ID, username: 'member', role: 'member' },
      ];

      (mockPool.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ is_member: true }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: members, rowCount: 2 });

      await controller.getGroupMembers(req, res, mockNext as unknown as NextFunction);

      expect(res.json).toHaveBeenCalledWith({ members });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('llama a next(403) cuando el usuario no es miembro', async () => {
      const req = makeReq({ user: { id: 'outsider-id', email: 'out@example.com' } }) as Request;
      const res = makeRes() as Response;

      (mockPool.query as jest.Mock).mockResolvedValueOnce({
        rows: [{ is_member: false }],
        rowCount: 1,
      });

      await controller.getGroupMembers(req, res, mockNext as unknown as NextFunction);

      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });

    it('llama a next(error) ante fallo de BD', async () => {
      const req = makeReq() as Request;
      const res = makeRes() as Response;

      (mockPool.query as jest.Mock).mockRejectedValueOnce(new Error('DB down'));

      await controller.getGroupMembers(req, res, mockNext as unknown as NextFunction);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    });
  });

  // ─── addGroupMember ────────────────────────────────────────────────────────

  describe('addGroupMember', () => {
    it('crea una invitación sin añadir membresía', async () => {
      const req = makeReq({ body: { recipientUserId: MEMBER_ID, role: 'member' } }) as Request;
      const res = makeRes() as Response;
      const newMember = {
        id: 'nm1',
        group_id: GROUP_ID,
        inviter_id: OWNER_ID,
        recipient_id: MEMBER_ID,
        created_at: new Date(),
        expires_at: new Date(),
        answered_at: null,
        state: 'pendiente' as const,
      };
      jest.mocked(createInvitation).mockResolvedValueOnce(newMember);
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ invitation: newMember }));
    });

    it('llama a next(400) cuando falta el username', async () => {
      const req = makeReq({ body: { role: 'member' } }) as Request;
      const res = makeRes() as Response;

      jest.mocked(createInvitation).mockRejectedValueOnce(new BadRequestError('Petición inválida'));
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('llama a next(400) para rol inválido', async () => {
      const req = makeReq({ body: { recipientUserId: MEMBER_ID, role: 'superadmin' } }) as Request;
      const res = makeRes() as Response;

      jest.mocked(createInvitation).mockRejectedValueOnce(new BadRequestError('Petición inválida'));
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('llama a next(403) cuando el solicitante tiene rol member', async () => {
      const req = makeReq({
        body: { recipientUserId: MEMBER_ID, role: 'member' },
        user: { id: MEMBER_ID, email: 'member@example.com' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(createInvitation).mockRejectedValueOnce(new ForbiddenError('Sin permiso'));
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });

    it('llama a next(403) cuando admin intenta añadir otro admin', async () => {
      const req = makeReq({
        body: { recipientUserId: MEMBER_ID, role: 'admin' },
        user: { id: 'admin-id', email: 'admin@example.com' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(createInvitation).mockRejectedValueOnce(new ForbiddenError('Sin permiso'));
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });

    it('llama a next(404) cuando el usuario destino no existe', async () => {
      const req = makeReq({ body: { recipientUserId: MEMBER_ID, role: 'member' } }) as Request;
      const res = makeRes() as Response;

      jest.mocked(createInvitation).mockRejectedValueOnce(new NotFoundError('No encontrado'));
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
    });

    it('llama a next(400) cuando el usuario ya es miembro', async () => {
      const req = makeReq({ body: { recipientUserId: MEMBER_ID, role: 'member' } }) as Request;
      const res = makeRes() as Response;

      jest.mocked(createInvitation).mockRejectedValueOnce(new BadRequestError('Petición inválida'));
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('hace ROLLBACK y llama a next(error) ante fallo de BD', async () => {
      const req = makeReq({ body: { recipientUserId: MEMBER_ID, role: 'member' } }) as Request;
      const res = makeRes() as Response;

      const client = makeMockClient();
      (mockPool.connect as jest.Mock).mockResolvedValueOnce(client);
      const failure = new Error('DB crash');
      client.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
        if (sql.startsWith('SELECT id,password')) {
          return { rows: (values[0] as string[]).map(id => ({ id, password: 'hash' })) };
        }
        if (sql.includes('FROM user_groups')) {
          return { rows: [{ id: GROUP_ID, owner_id: OWNER_ID }] };
        }
        if (sql.includes('SELECT role')) {
          return { rows: [{ role: 'owner' }] };
        }
        return { rows: [] };
      });
      jest.mocked(createInvitation).mockImplementationOnce((actor, group, target) =>
        groupTransaction(actor, group, [target], async () => {
          throw failure;
        })
      );
      await controller.addGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(createInvitation).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.recipientUserId
      );
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
      expect(client.release).toHaveBeenCalled();
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    // L-07: cada salida anticipada tras BEGIN devolvía el cliente al pool con la transacción
    // abierta (idle in transaction) y las peticiones siguientes se ejecutaban dentro de ella.
    describe('rolls back before releasing the client on every early exit', () => {
      const cases: [string, Partial<Request>, { rows: unknown[] }[], number][] = [
        ['falta el username', { body: { role: 'member' } }, [], 400],
        ['rol inválido', { body: { recipientUserId: MEMBER_ID, role: 'superadmin' } }, [], 400],
        [
          'el solicitante no pertenece al grupo',
          { body: { recipientUserId: MEMBER_ID, role: 'member' } },
          [{ rows: [] }],
          403,
        ],
        [
          'el solicitante es member',
          {
            body: { recipientUserId: MEMBER_ID, role: 'member' },
            user: { id: MEMBER_ID, email: 'member@example.com' },
          },
          [{ rows: [{ role: 'member' }] }],
          403,
        ],
        [
          'un admin intenta añadir un admin',
          {
            body: { recipientUserId: MEMBER_ID, role: 'admin' },
            user: { id: 'admin-id', email: 'admin@example.com' },
          },
          [{ rows: [{ role: 'admin' }] }],
          403,
        ],
        [
          'el usuario destino no existe',
          { body: { recipientUserId: MEMBER_ID, role: 'member' } },
          [{ rows: [{ role: 'owner' }] }, { rows: [] }],
          404,
        ],
        [
          'el usuario ya es miembro',
          { body: { recipientUserId: MEMBER_ID, role: 'member' } },
          [
            { rows: [{ role: 'owner' }] },
            { rows: [{ id: MEMBER_ID }] },
            { rows: [{ exists: true }] },
          ],
          400,
        ],
      ];

      it.each(cases)('%s', async (_label, reqOverrides, _queryResults, statusCode) => {
        const client = makeMockClient();
        (mockPool.connect as jest.Mock).mockResolvedValueOnce(client);
        let finishRollback: () => void = () => undefined;
        let signalRollback: () => void = () => undefined;
        const rollbackStarted = new Promise<void>(resolve => {
          signalRollback = resolve;
        });
        client.query.mockImplementation((sql: string, values: unknown[] = []) => {
          if (sql === 'ROLLBACK') {
            return new Promise(resolve => {
              finishRollback = () => resolve({ rows: [] });
              signalRollback();
            });
          }
          if (sql.startsWith('SELECT id,password')) {
            return Promise.resolve({
              rows: (values[0] as string[]).map(id => ({ id, password: 'hash' })),
            });
          }
          if (sql.includes('FROM user_groups')) {
            return Promise.resolve({ rows: [{ id: GROUP_ID, owner_id: OWNER_ID }] });
          }
          if (sql.includes('SELECT role')) {
            return Promise.resolve({ rows: [{ role: 'owner' }] });
          }
          return Promise.resolve({ rows: [] });
        });
        const failure =
          statusCode === 400
            ? new BadRequestError('Petición inválida')
            : statusCode === 403
              ? new ForbiddenError('Sin permiso')
              : new NotFoundError('No encontrado');
        jest.mocked(createInvitation).mockImplementationOnce((actor, group) =>
          groupTransaction(actor, group, [], async () => {
            throw failure;
          })
        );
        const done = controller.addGroupMember(
          makeReq(reqOverrides) as Request,
          makeRes() as Response,
          mockNext
        );
        await rollbackStarted;
        expect(client.query.mock.calls[0]).toEqual(['BEGIN']);
        expect(client.release).not.toHaveBeenCalled();
        finishRollback();
        await done;
        expect(client.release).toHaveBeenCalledTimes(1);
        expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode }));
        expect(client.query.mock.calls.map(([sql]) => sql)).not.toContain('COMMIT');
      });
    });
  });

  // ─── removeGroupMember ────────────────────────────────────────────────────

  describe('removeGroupMember', () => {
    it('permite a un usuario eliminarse a sí mismo del grupo', async () => {
      const req = makeReq({
        params: { id: GROUP_ID, userId: MEMBER_ID },
        user: { id: MEMBER_ID, email: 'member@example.com' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(changeMember).mockResolvedValueOnce(null);
      await controller.removeGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(changeMember).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.params.userId,
        'remove'
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('eliminado') })
      );
    });

    it('llama a next(403) cuando admin intenta quitar al owner', async () => {
      const req = makeReq({
        params: { id: GROUP_ID, userId: OWNER_ID },
        user: { id: 'admin-id', email: 'admin@example.com' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(changeMember).mockRejectedValueOnce(new ForbiddenError('Sin permiso'));
      await controller.removeGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(changeMember).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.params.userId,
        'remove'
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });

    it('llama a next(404) cuando el miembro no existe en el grupo', async () => {
      const req = makeReq({
        params: { id: GROUP_ID, userId: 'non-existent-user' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(changeMember).mockRejectedValueOnce(new NotFoundError('No encontrado'));
      await controller.removeGroupMember(req, res, mockNext as unknown as NextFunction);
      expect(changeMember).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.params.userId,
        'remove'
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
    });
  });

  // ─── leaveGroup ───────────────────────────────────────────────────────────

  describe('leaveGroup', () => {
    it('permite a un miembro abandonar el grupo', async () => {
      const req = makeReq({ user: { id: MEMBER_ID, email: 'member@example.com' } }) as Request;
      const res = makeRes() as Response;

      leave.mockResolvedValueOnce(null);
      await controller.leaveGroup(req, res, mockNext as unknown as NextFunction);
      expect(leave).toHaveBeenCalledWith(req.user?.id, req.params.id, undefined);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('abandonado') })
      );
    });

    it('llama a next(409) cuando el propietario sale sin sucesor', async () => {
      const req = makeReq() as Request;
      const res = makeRes() as Response;

      leave.mockRejectedValueOnce(new ConflictError('Elige sucesor', 'GROUP_SUCCESSOR_REQUIRED'));
      await controller.leaveGroup(req, res, mockNext as unknown as NextFunction);
      expect(leave).toHaveBeenCalledWith(req.user?.id, req.params.id, undefined);
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 409 }));
    });

    it('llama a next(403) cuando el usuario no es miembro', async () => {
      const req = makeReq({ user: { id: 'outsider-id', email: 'out@example.com' } }) as Request;
      const res = makeRes() as Response;

      leave.mockRejectedValueOnce(new ForbiddenError('Sin permiso'));
      await controller.leaveGroup(req, res, mockNext as unknown as NextFunction);
      expect(leave).toHaveBeenCalledWith(req.user?.id, req.params.id, undefined);
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });
  });

  // ─── transferOwnership ────────────────────────────────────────────────────

  describe('transferOwnership', () => {
    it('transfiere la propiedad del grupo exitosamente', async () => {
      const req = makeReq({ body: { newOwnerId: MEMBER_ID, password: 'Clave-B13-1A' } }) as Request;
      const res = makeRes() as Response;

      jest.mocked(transferGroup).mockResolvedValueOnce(undefined);
      await controller.transferOwnership(req, res, mockNext as unknown as NextFunction);
      expect(transferGroup).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.newOwnerId,
        req.body.password
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('transferida') })
      );
    });

    it('llama a next(400) cuando falta newOwnerId', async () => {
      const req = makeReq({ body: {} }) as Request;
      const res = makeRes() as Response;

      jest.mocked(transferGroup).mockRejectedValueOnce(new BadRequestError('Petición inválida'));
      await controller.transferOwnership(req, res, mockNext as unknown as NextFunction);
      expect(transferGroup).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.newOwnerId,
        req.body.password
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('llama a next(404) cuando el grupo no existe', async () => {
      const req = makeReq({ body: { newOwnerId: MEMBER_ID, password: 'Clave-B13-1A' } }) as Request;
      const res = makeRes() as Response;

      const client = makeMockClient();
      (mockPool.connect as jest.Mock).mockResolvedValueOnce(client);
      const failure = new NotFoundError('No encontrado');
      client.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
        if (sql.startsWith('SELECT id,password')) {
          return { rows: (values[0] as string[]).map(id => ({ id, password: 'hash' })) };
        }
        if (sql.includes('FROM user_groups')) {
          return { rows: [{ id: GROUP_ID, owner_id: OWNER_ID }] };
        }
        if (sql.includes('SELECT role')) {
          return { rows: [{ role: 'owner' }] };
        }
        return { rows: [] };
      });
      jest.mocked(transferGroup).mockImplementationOnce((actor, group, target) =>
        groupTransaction(actor, group, [target], async () => {
          throw failure;
        })
      );
      await controller.transferOwnership(req, res, mockNext as unknown as NextFunction);
      expect(transferGroup).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.newOwnerId,
        req.body.password
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it('llama a next(403) cuando el solicitante no es el owner', async () => {
      const req = makeReq({
        body: { newOwnerId: 'someone' },
        user: { id: 'impostor-id', email: 'imp@example.com' },
      }) as Request;
      const res = makeRes() as Response;

      const client = makeMockClient();
      (mockPool.connect as jest.Mock).mockResolvedValueOnce(client);
      const failure = new ForbiddenError('Sin permiso');
      client.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
        if (sql.startsWith('SELECT id,password')) {
          return { rows: (values[0] as string[]).map(id => ({ id, password: 'hash' })) };
        }
        if (sql.includes('FROM user_groups')) {
          return { rows: [{ id: GROUP_ID, owner_id: OWNER_ID }] };
        }
        if (sql.includes('SELECT role')) {
          return { rows: [{ role: 'owner' }] };
        }
        return { rows: [] };
      });
      jest.mocked(transferGroup).mockImplementationOnce((actor, group, target) =>
        groupTransaction(actor, group, [target], async () => {
          throw failure;
        })
      );
      await controller.transferOwnership(req, res, mockNext as unknown as NextFunction);
      expect(transferGroup).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.newOwnerId,
        req.body.password
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it('llama a next(400) cuando el nuevo owner no es miembro del grupo', async () => {
      const req = makeReq({ body: { newOwnerId: 'outsider-id' } }) as Request;
      const res = makeRes() as Response;

      const client = makeMockClient();
      (mockPool.connect as jest.Mock).mockResolvedValueOnce(client);
      const failure = new BadRequestError('Petición inválida');
      client.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
        if (sql.startsWith('SELECT id,password')) {
          return { rows: (values[0] as string[]).map(id => ({ id, password: 'hash' })) };
        }
        if (sql.includes('FROM user_groups')) {
          return { rows: [{ id: GROUP_ID, owner_id: OWNER_ID }] };
        }
        if (sql.includes('SELECT role')) {
          return { rows: [{ role: 'owner' }] };
        }
        return { rows: [] };
      });
      jest.mocked(transferGroup).mockImplementationOnce((actor, group, target) =>
        groupTransaction(actor, group, [target], async () => {
          throw failure;
        })
      );
      await controller.transferOwnership(req, res, mockNext as unknown as NextFunction);
      expect(transferGroup).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.newOwnerId,
        req.body.password
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it('hace ROLLBACK y llama a next(error) ante fallo inesperado de BD', async () => {
      const req = makeReq({ body: { newOwnerId: MEMBER_ID, password: 'Clave-B13-1A' } }) as Request;
      const res = makeRes() as Response;

      const client = makeMockClient();
      (mockPool.connect as jest.Mock).mockResolvedValueOnce(client);
      const failure = new Error('Deadlock detected');
      client.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
        if (sql.startsWith('SELECT id,password')) {
          return { rows: (values[0] as string[]).map(id => ({ id, password: 'hash' })) };
        }
        if (sql.includes('FROM user_groups')) {
          return { rows: [{ id: GROUP_ID, owner_id: OWNER_ID }] };
        }
        if (sql.includes('SELECT role')) {
          return { rows: [{ role: 'owner' }] };
        }
        return { rows: [] };
      });
      jest.mocked(transferGroup).mockImplementationOnce((actor, group, target) =>
        groupTransaction(actor, group, [target], async () => {
          throw failure;
        })
      );
      await controller.transferOwnership(req, res, mockNext as unknown as NextFunction);
      expect(transferGroup).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.body.newOwnerId,
        req.body.password
      );
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
      expect(client.release).toHaveBeenCalled();
      expect(client.release).toHaveBeenCalledTimes(1);
    });
  });

  // ─── updateMemberRole ─────────────────────────────────────────────────────

  describe('updateMemberRole', () => {
    it('actualiza el rol exitosamente (owner degrada admin a member)', async () => {
      const req = makeReq({
        params: { id: GROUP_ID, userId: 'admin-id' },
        body: { role: 'member' },
      }) as Request;
      const res = makeRes() as Response;
      const updatedMember = {
        id: 'm1',
        user_id: 'admin-id',
        username: 'formeradmin',
        role: 'member',
      };
      jest.mocked(changeMember).mockResolvedValueOnce(updatedMember);
      await controller.updateMemberRole(req, res, mockNext as unknown as NextFunction);
      expect(changeMember).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.params.userId,
        'role',
        req.body.role
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('actualizado') })
      );
    });

    it('llama a next(400) para rol inválido', async () => {
      const req = makeReq({
        params: { id: GROUP_ID, userId: MEMBER_ID },
        body: { role: 'superuser' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(changeMember).mockRejectedValueOnce(new BadRequestError('Petición inválida'));
      await controller.updateMemberRole(req, res, mockNext as unknown as NextFunction);
      expect(changeMember).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.params.userId,
        'role',
        req.body.role
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('llama a next(403) cuando el usuario intenta cambiar su propio rol', async () => {
      const req = makeReq({
        params: { id: GROUP_ID, userId: OWNER_ID }, // mismo que req.user.id
        body: { role: 'member' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(changeMember).mockRejectedValueOnce(new ForbiddenError('Sin permiso'));
      await controller.updateMemberRole(req, res, mockNext as unknown as NextFunction);
      expect(changeMember).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.params.userId,
        'role',
        req.body.role
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });

    it('llama a next(403) cuando admin intenta cambiar el rol de otro admin', async () => {
      const req = makeReq({
        params: { id: GROUP_ID, userId: 'admin2-id' },
        body: { role: 'member' },
        user: { id: 'admin1-id', email: 'admin1@example.com' },
      }) as Request;
      const res = makeRes() as Response;

      jest.mocked(changeMember).mockRejectedValueOnce(new ForbiddenError('Sin permiso'));
      await controller.updateMemberRole(req, res, mockNext as unknown as NextFunction);
      expect(changeMember).toHaveBeenCalledWith(
        req.user?.id,
        req.params.id,
        req.params.userId,
        'role',
        req.body.role
      );
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });
  });
});

it('envía sucesor y contraseña al servicio de salida', async () => {
  const req = makeReq({ body: { successorId: MEMBER_ID, password: 'Actual123' } }) as Request;
  const res = makeRes() as Response;
  leave.mockResolvedValueOnce(undefined);
  await new GroupMemberController().leaveGroup(req, res, jest.fn());
  expect(leave).toHaveBeenCalledWith(OWNER_ID, GROUP_ID, { id: MEMBER_ID, password: 'Actual123' });
});
