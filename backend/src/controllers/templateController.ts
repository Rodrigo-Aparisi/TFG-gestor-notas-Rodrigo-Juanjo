import { Request, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
import { BodyRequest } from '../middleware/validate';
import { templates } from '../templates/service';
import { saveTemplateSchema } from '../validation/schemas/template.schema';

function userId(req: { user?: Request['user'] }): string {
  if (!req.user?.id) {
    throw new UnauthorizedError('Usuario no autenticado');
  }
  return req.user.id;
}

export const templateController = {
  async list(req: Request, res: Response) {
    res.json({ templates: await templates.list(userId(req)) });
  },

  async save(req: BodyRequest<typeof saveTemplateSchema>, res: Response) {
    res.json({ template: await templates.save(userId(req), req.params.id, req.body) });
  },

  async remove(req: Request, res: Response) {
    await templates.remove(userId(req), req.params.id);
    res.json({ success: true });
  },
};
