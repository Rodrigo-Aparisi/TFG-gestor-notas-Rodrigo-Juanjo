import { BadRequestError } from '../errors/AppError';
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';

// La web enseña estas razones a quien la usa: las que Zod redacta solo, también en español.
z.config(z.locales.es());

const queries = new WeakMap<Request, unknown>();
type Source = 'body' | 'params' | 'query';
const labels = {
  body: 'Validación fallida',
  params: 'Parámetros inválidos',
  query: 'Query inválida',
};
function middleware<S extends z.ZodType>(schema: S, source: Source) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = await schema.parseAsync(req[source]);
      if (source === 'body') {
        req.body = parsed;
      } else if (source === 'params') {
        req.params = parsed as Request['params'];
      } else {
        queries.set(req, parsed);
      }
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors = error.issues.map(issue => ({
          field: issue.path.join('.'),
          message: issue.message,
        }));
        const past = error.issues.some(
          issue => issue.code === 'custom' && issue.params?.code === 'REMINDER_IN_PAST'
        );
        res.status(400).json({
          error: past
            ? { message: 'Esa hora ya ha pasado', code: 'REMINDER_IN_PAST' }
            : { message: labels[source], code: 'VALIDATION_ERROR' },
          details: errors.map(item => `${item.field}: ${item.message}`).join('\n'),
          errors,
        });
      } else {
        res.status(500).json({
          error: {
            message: 'Error al validar datos',
            code: 'INTERNAL_ERROR',
          },
        });
      }
    }
  };
}
export const validate = <S extends z.ZodType>(schema: S) => middleware(schema, 'body');
export const validateParams = <S extends z.ZodType>(schema: S) => middleware(schema, 'params');
export const validateQuery = <S extends z.ZodType>(schema: S) => middleware(schema, 'query');
export function queryInput<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  if (queries.has(req)) {
    return queries.get(req) as z.output<S>;
  }
  // Las llamadas directas de tests también validan; HTTP ya pasó por el middleware.
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) {
    throw new BadRequestError('Parámetros de consulta inválidos');
  }
  return parsed.data;
}
export type BodyRequest<S extends z.ZodType> = Request<Request['params'], unknown, z.output<S>>;
