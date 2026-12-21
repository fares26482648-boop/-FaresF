import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'serve-and-copy-root-assets',
        configureServer(server): void {
          const rootAssets = path.resolve(__dirname, 'assets');
          server.middlewares.use('/assets', (req, res, next) => {
            if (!req.url || req.method !== 'GET' && req.method !== 'HEAD') {
              next();
              return;
            }
            const cleanPath = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
            if (!cleanPath || cleanPath.includes('..')) {
              next();
              return;
            }
            const filePath = path.resolve(rootAssets, cleanPath);
            if (!filePath.startsWith(rootAssets + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
              next();
              return;
            }
            const ext = path.extname(filePath).toLowerCase();
            const mime =
              ext === '.glb' ? 'model/gltf-binary'
                : ext === '.gltf' ? 'model/gltf+json'
                  : ext === '.png' ? 'image/png'
                    : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
                      : ext === '.webp' ? 'image/webp'
                        : 'application/octet-stream';
            res.setHeader('Content-Type', mime);
            if (req.method === 'HEAD') {
              res.statusCode = 200;
              res.end();
              return;
            }
            fs.createReadStream(filePath).pipe(res);
          });
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Keep uploaded GLB building models in the production Pages bundle.
          const rootAssets = path.resolve(__dirname, 'assets');
          const distRootAssets = path.resolve(distDir, 'assets');
          if (fs.existsSync(distDir) && fs.existsSync(rootAssets)) {
            fs.cpSync(rootAssets, distRootAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
