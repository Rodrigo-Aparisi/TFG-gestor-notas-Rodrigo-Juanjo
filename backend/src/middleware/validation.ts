import { Request, Response, NextFunction } from 'express';

export const validateRegister = (req: Request, res: Response, next: NextFunction): void => {
  const { username, email, password } = req.body;

  // Validar email
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    res.status(400).json({ error: { message: 'Email inválido', code: 'VALIDATION_ERROR' } });
    return;
  }

  // Validar contraseña
  if (password.length < 6) {
    res
      .status(400)
      .json({
        error: {
          message: 'La contraseña debe tener al menos 6 caracteres',
          code: 'VALIDATION_ERROR',
        },
      });
    return;
  }

  // Validar username
  if (username.length < 3) {
    res
      .status(400)
      .json({
        error: {
          message: 'El username debe tener al menos 3 caracteres',
          code: 'VALIDATION_ERROR',
        },
      });
    return;
  }

  next();
};
