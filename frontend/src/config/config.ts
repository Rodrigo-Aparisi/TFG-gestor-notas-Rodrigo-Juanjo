// src/config/config.ts

// Determinar el entorno actual
const isProduction = import.meta.env.PROD;

// Configuración base
const config = {
  // API URLs
  API_URL: import.meta.env.VITE_API_URL,
  // Con CRA eran process.env.API_URL y process.env.FRONT_URL, que CRA nunca expone (solo REACT_APP_*):
  // valían undefined y siguen valiendo undefined. Fallo latente anotado para C.
  BASE_URL: undefined as string | undefined,
  FRONT_URL: undefined as string | undefined,

  // Rutas para imágenes
  UPLOAD_PATH: '/uploads/profile-images/',

  // Configuraciones específicas por entorno
  ENABLE_LOGS: !isProduction,

  // Nombre de la aplicación
  APP_NAME: 'Olympus Scribe',

  // Versión de la aplicación
  VERSION: '1.0.0',
};

export default config;
