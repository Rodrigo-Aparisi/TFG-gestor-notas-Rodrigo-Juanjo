import { Router } from 'express';
import { register, login, refreshAccessToken, logout } from '../controllers/auth.controller';
import { loginLimiter, registerLimiter } from '../middleware/rateLimiter';
import { passkeyEntry } from '../passkeys/route';
import { secondStepEntry } from '../secondStep/route';
import { validate } from '../middleware/validate';
import { registerSchema, loginSchema } from '../validation/schemas/user.schema';

const router = Router();

// Public routes with rate limiting and Zod validation
router.post('/register', registerLimiter, validate(registerSchema), register);
router.post('/login', loginLimiter, validate(loginSchema), login);
router.use('/passkey', passkeyEntry);
router.use('/second-step', secondStepEntry);
router.post('/refresh', refreshAccessToken);

// Logout sin access token obligatorio: revoca con la cookie del refresh token (tras recargar,
// el frontend aún no tiene access token). La defensa CSRF X-Requested-With es global (index.ts).
router.post('/logout', logout);

export default router;
