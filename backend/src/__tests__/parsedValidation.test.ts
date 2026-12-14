import { Request, Response } from 'express';
import { z } from 'zod';
import { validate, validateParams, validateQuery, queryInput } from '../middleware/validate';
const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
it('el controlador recibe trim y default, sin modificar contraseña', async () => {
  const schema = z
    .object({ name: z.string().trim(), role: z.string().default('member'), password: z.string() })
    .strict();
  const req = { body: { name: ' Grupo ', password: ' pass ' } } as Request;
  const next = jest.fn();
  await validate(schema)(req, res() as unknown as Response, next);
  expect(req.body).toEqual({ name: 'Grupo', role: 'member', password: ' pass ' });
  expect(next).toHaveBeenCalledWith();
});
it('query de solo lectura y params conservan las transformaciones', async () => {
  const query = z.object({ page: z.string().transform(Number) });
  const params = z.object({ id: z.string().trim() });
  const req = { params: { id: ' 1 ' } } as unknown as Request;
  Object.defineProperty(req, 'query', { get: () => ({ page: '2' }) });
  const next = jest.fn();
  await validateQuery(query)(req, res() as unknown as Response, next);
  await validateParams(params)(req, res() as unknown as Response, next);
  expect(queryInput(req, query)).toEqual({ page: 2 });
  expect(req.params).toEqual({ id: '1' });
  expect(next).toHaveBeenCalledTimes(2);
});
it('rechaza arrays de query y claves desconocidas sin copiar sus valores', async () => {
  const req = { query: { q: ['marca', 'marca'] } } as unknown as Request;
  const response = res();
  await validateQuery(z.object({ q: z.string() }).strict())(
    req,
    response as unknown as Response,
    jest.fn()
  );
  expect(response.status).toHaveBeenCalledWith(400);
  expect(JSON.stringify(response.json.mock.calls)).not.toContain('marca');
});
