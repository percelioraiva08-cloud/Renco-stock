import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'vite';

function resolveBuildInfo(command: 'build' | 'serve'): { version: string; builtAt: string } {
  const builtAt =
    command === 'serve'
      ? process.env.DEV_APP_BUILT_AT?.trim() || new Date().toISOString()
      : new Date().toISOString();

  // Em desenvolvimento usa o identificador de arranque do servidor para detetar novas atualizações
  if (command === 'serve') {
    const devVersion = process.env.DEV_APP_BUILD_VERSION?.trim() || 'v3.9.3-dev';
    return { version: devVersion, builtAt };
  }

  const envVersion = process.env.APP_BUILD_VERSION || process.env.VITE_APP_BUILD_VERSION;
  if (envVersion && envVersion.trim()) {
    return { version: envVersion.trim(), builtAt };
  }

  let gitHash = '';
  try {
    gitHash = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    gitHash = '';
  }

  const buildStamp = Date.now().toString(36);
  const version = gitHash ? `v3.9.3-${gitHash}-${buildStamp}` : `v3.9.3-${buildStamp}`;
  return { version, builtAt };
}

export default defineConfig(({ command }) => {
  const { version: APP_BUILD_VERSION, builtAt: APP_BUILT_AT } = resolveBuildInfo(command);

  return {
    define: {
      APP_BUILD_VERSION: JSON.stringify(APP_BUILD_VERSION),
      APP_BUILT_AT: JSON.stringify(APP_BUILT_AT),
      'window.__APP_BUILD_VERSION__': JSON.stringify(APP_BUILD_VERSION),
      'window.__APP_BUILT_AT__': JSON.stringify(APP_BUILT_AT),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'html-transform-build-version',
        transformIndexHtml(html: string) {
          return html
            .replace(/%APP_BUILD_VERSION%/g, APP_BUILD_VERSION)
            .replace(/%APP_BUILT_AT%/g, APP_BUILT_AT);
        },
      },
      {
        name: 'emit-version-json',
        generateBundle() {
          if (command === 'build') {
            this.emitFile({
              type: 'asset',
              fileName: 'version.json',
              source: JSON.stringify(
                { version: APP_BUILD_VERSION, builtAt: APP_BUILT_AT },
                null,
                2
              ),
            });
            // Lightweight self-destroying /sw.js fallback (without Workbox/Terser workers that can stall builds)
            this.emitFile({
              type: 'asset',
              fileName: 'sw.js',
              source:
                'self.addEventListener("install",function(){self.skipWaiting()});self.addEventListener("activate",function(e){e.waitUntil(self.registration.unregister().then(function(){return self.clients.matchAll()}).then(function(cs){cs.forEach(function(c){c.navigate(c.url)})}))});',
            });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        react: path.resolve(__dirname, 'node_modules/react'),
        'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
      },
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'recharts',
        'framer-motion',
        'motion/react',
      ],
      holdUntilCrawlEnd: true,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 2500,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      hmr: false,
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: ['**/data/**', '**/dist/**', '**/.git/**'],
            },
    },
  };
});
