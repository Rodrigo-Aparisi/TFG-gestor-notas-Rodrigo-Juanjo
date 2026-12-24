import express from 'express';
import { templateController } from '../controllers/templateController';
import { authenticateToken } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { validate, validateParams } from '../middleware/validate';
import { idParams } from '../validation/schemas/operations.schema';
import { saveTemplateSchema } from '../validation/schemas/template.schema';

const router = express.Router();

router.use(authenticateToken);
router.get('/', asyncHandler(templateController.list));
router.put(
  '/:id',
  validateParams(idParams),
  validate(saveTemplateSchema),
  asyncHandler(templateController.save)
);
router.delete('/:id', validateParams(idParams), asyncHandler(templateController.remove));

export default router;
