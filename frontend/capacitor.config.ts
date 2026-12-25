import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'net.dynv6.olympuscribe',
  appName: 'Olympus',
  webDir: 'dist',
  // Como la web instalada (`start_url` de manifest.json): abre en las notas, no en la portada.
  server: { appStartPath: '/notes' },
};

export default config;
