import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Plain HTTP. Note: WebXR needs a secure context, which over HTTP means `localhost` only —
// on Quest use `adb reverse tcp:5174 tcp:5174` and open http://localhost:5174/ in the headset.
//
// `npm run build:standalone` (mode "standalone") inlines all JS/CSS into one self-contained
// dist-standalone/index.html.
export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    base: './',
    plugins: standalone ? [viteSingleFile()] : [],
    server: {
      host: true,
      port: 5174,
    },
    preview: {
      host: true,
      port: 4173,
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1500,
      outDir: standalone ? 'dist-standalone' : 'dist',
      copyPublicDir: !standalone,
    },
  };
});
