import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

const VIRTUAL_BUNDLED_KB_ID = 'virtual:nurnote-bundled-knowledge';
const RESOLVED_VIRTUAL_BUNDLED_KB_ID = '\0' + VIRTUAL_BUNDLED_KB_ID;

function resolveBundledKnowledgePackPath(): string | null {
  if (process.env.NURNOTE_PUBLIC_BUILD === 'true') {
    return null;
  }

  const explicitEnv = process.env.NURNOTE_BUNDLED_KNOWLEDGE_PACK?.trim();
  if (explicitEnv) {
    const resolved = path.isAbsolute(explicitEnv)
      ? explicitEnv
      : path.resolve(ROOT_DIR, explicitEnv);
    return fs.existsSync(resolved) ? resolved : null;
  }

  // Private local/trial build auto-discovery from gitignored `.private-packs/`
  const privateDir = path.resolve(ROOT_DIR, '.private-packs');
  const preferredCandidates = [
    path.join(privateDir, 'bundled-knowledge.json'),
    path.join(privateDir, 'nurnote-knowledge-beta-0.2-preview1.json'),
  ];
  for (const candidate of preferredCandidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'nurnote-bundled-knowledge',
        resolveId(id: string) {
          if (id === VIRTUAL_BUNDLED_KB_ID) {
            return RESOLVED_VIRTUAL_BUNDLED_KB_ID;
          }
          return undefined;
        },
        load(id: string) {
          if (id !== RESOLVED_VIRTUAL_BUNDLED_KB_ID) {
            return undefined;
          }
          const packPath = resolveBundledKnowledgePackPath();
          if (!packPath) {
            return 'export const BUNDLED_KNOWLEDGE_PACKAGE_RAW = null;\nexport const BUNDLED_KNOWLEDGE_PACK_FILENAME = null;\n';
          }
          const raw = fs.readFileSync(packPath, 'utf-8');
          const filename = path.basename(packPath);
          return (
            `export const BUNDLED_KNOWLEDGE_PACKAGE_RAW = ${JSON.stringify(raw)};\n` +
            `export const BUNDLED_KNOWLEDGE_PACK_FILENAME = ${JSON.stringify(filename)};\n`
          );
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png', 'icon.svg'],
        manifest: {
          id: '/',
          name: '护小记 — 护理职称 AI 伴学',
          short_name: '护小记',
          description:
            '手机端护理职称备考 AI 伴学工具（当前支持初级护师四科，可拓展护考与主管护师）：FSRS 抗遗忘口诀闪卡、PDF 讲义制卡、拍错题四科串联、A3/A4 病例追问、通勤双人播客。',
          theme_color: '#0E746D',
          background_color: '#F6F8F9',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(ROOT_DIR, 'dist');
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/')) return 'vendor-react';
            if (id.includes('/lucide-react/')) return 'vendor-icons';
            if (id.includes('/motion/') || id.includes('/framer-motion/')) return 'vendor-motion';
            if (id.includes('/zod/') || id.includes('/ts-fsrs/')) return 'vendor-core';
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
