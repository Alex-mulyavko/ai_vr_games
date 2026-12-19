import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// WebXR на Quest работает только по HTTPS, поэтому по умолчанию включён
// самоподписанный сертификат. Режим "http" (npm run dev:http) — для отладки на ПК.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'http' ? [] : [basicSsl()],
  server: { host: true },
  preview: { host: true },
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 },
}));
