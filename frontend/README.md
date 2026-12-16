# Frontend de Olympus Scribe

React 18 con TypeScript, compilado con [Vite](https://vite.dev/) y probado con [Vitest](https://vitest.dev/).
Tailwind CSS 4 se aplica por PostCSS (`postcss.config.js`).

## Configuración

Crear `frontend/.env` con la URL de la API:

```env
VITE_API_URL=http://localhost:3001/api
```

Vite solo expone al navegador las variables que empiezan por `VITE_`, y las fija al compilar: si cambia, hay que
volver a compilar.

## Scripts

| Comando | Acción |
|---|---|
| `npm start` | Servidor de desarrollo en <http://localhost:3000> |
| `npm run build` | Compilación de producción en `dist/` |
| `npm run preview` | Sirve `dist/` para revisarlo en local |
| `npm test` | Vitest en modo vigilancia |
| `npm run test:ci` | Vitest una vez, con cobertura en `coverage/` |
| `npm run lint` | ESLint 9 (`eslint.config.mjs`) |
| `npm run typecheck` | TypeScript sin emitir |
| `npm run format` / `npm run format:check` | Prettier (escritura / comprobación) |
