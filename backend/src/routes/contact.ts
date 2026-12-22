import * as op from '../validation/schemas/operations.schema';
import { validate as checkBody } from '../middleware/validate';
import express from 'express';
import { emailService } from '../services/emailService';
import { Request, Response, NextFunction } from 'express';
import { contactLimiter } from '../middleware/rateLimiter';

const router = express.Router();

// Ruta para el formulario de contacto
router.post(
  '/',
  contactLimiter,
  checkBody(op.contactBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, email, message } = req.body;

      if (!name || !email || !message) {
        return res.status(400).json({
          error: { message: 'Datos incompletos', code: 'CONTACT_ERROR' },
          message: 'Todos los campos son requeridos',
        });
      }

      // Usar la nueva función específica para contacto
      const success = await emailService.sendContactEmail(name, email, message);

      if (success) {
        return res.status(200).json({
          success: true,
          message: 'Mensaje enviado correctamente',
        });
      } else {
        throw new Error('No se pudo enviar el mensaje');
      }
    } catch (error) {
      console.error('Error en ruta de contacto:');
      res.status(500).json({
        error: { message: 'Error interno del servidor', code: 'INTERNAL_ERROR' },
        message: 'No se pudo enviar el mensaje',
      });
    }
  }
);

export default router;
