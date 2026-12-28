import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'net.dynv6.olympuscribe',
  appName: 'Olympus',
  webDir: 'dist',
  // El de la web, para que no asome el blanco del sistema mientras carga la primera página.
  backgroundColor: '#161513',
  // La sesión la lleva `AppSession.swift`: que ninguna otra pieza haga peticiones ni guarde cookies.
  plugins: {
    AppSession: { server: process.env.VITE_API_URL ?? 'https://olympuscribe.dynv6.net/api' },
    CapacitorHttp: { disabled: true },
    CapacitorCookies: { disabled: true },
  },
};

export default config;
