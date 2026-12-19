import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { viteSingleFile } from 'vite-plugin-singlefile';

// WebXR на Quest работает только по HTTPS, поэтому по умолчанию включён
// самоподписанный сертификат. Режим "http" (npm run dev:http) — для отладки на ПК.
// Режим "single" (npm run build:single) собирает всю игру в один HTML-файл.
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    plugins: single ? [viteSingleFile()] : mode === 'http' ? [] : [basicSsl()],
    server: { host: true },
    preview: { host: true },
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 1200,
      outDir: single ? 'dist-single' : 'dist',
    },
  };
});
