// Carga backend/.env, si existe, en process.env (sin pisar lo que ya trae el entorno). index.ts y
// migrate.ts lo importan antes que nada; en el contenedor las variables las pone compose.
import dotenv from 'dotenv';

dotenv.config();
