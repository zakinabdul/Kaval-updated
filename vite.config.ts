import { defineConfig, loadEnv } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

function figmaAssetResolver() {
  return {
    name: 'figma-asset-resolver',
    resolveId(id: string) {
      if (id.startsWith('figma:asset/')) {
        const filename = id.replace('figma:asset/', '')
        return path.resolve(__dirname, 'src/assets', filename)
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      figmaAssetResolver(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        // Use our own manifest.webmanifest — don't generate one
        manifest: false,
        // Include all static assets in the precache
        includeAssets: ['favicon.jpg', 'icons/*.png'],
        devOptions: {
          // Enable SW in dev so you can test offline behaviour locally
          enabled: false,
        },
        workbox: {
          // Precache all built JS/CSS/HTML/fonts
          globPatterns: ['**/*.{js,css,html,ico,jpg,png,svg,woff,woff2}'],
          // Skip waiting so the new SW activates immediately on update
          skipWaiting: true,
          clientsClaim: true,
          runtimeCaching: [
            {
              // Firebase Firestore — NetworkFirst: try live data, fall back to
              // cached response if the network fails (critical for rural 2G)
              urlPattern: /^https:\/\/firestore\.googleapis\.com\/.*/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'firestore-cache',
                networkTimeoutSeconds: 5,
                expiration: {
                  maxEntries: 50,
                  maxAgeSeconds: 60 * 60, // 1 hour
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              // Firebase Storage / Cloudinary product images — CacheFirst:
              // serve from cache instantly, refresh in background
              urlPattern: /^https:\/\/res\.cloudinary\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'cloudinary-image-cache',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 7 * 24 * 60 * 60, // 7 days
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              // Firebase Storage download URLs
              urlPattern: /^https:\/\/firebasestorage\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'firebase-storage-cache',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 7 * 24 * 60 * 60, // 7 days
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              // Google Fonts (Inter) — StaleWhileRevalidate: serve cached font
              // instantly, update in background
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 365 * 24 * 60 * 60, // 1 year
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      proxy: {
        '/api/fast2sms': {
          target: 'https://www.fast2sms.com',
          changeOrigin: true,
          rewrite: (pathStr) => {
            const cleanPath = pathStr.replace(/^\/api\/fast2sms/, '/dev/bulkV2');
            const apiKey = env.FAST2SMS_API_KEY || env.VITE_FAST2SMS_API_KEY;
            if (apiKey && !cleanPath.includes('authorization=')) {
              const separator = cleanPath.includes('?') ? '&' : '?';
              return `${cleanPath}${separator}authorization=${encodeURIComponent(apiKey)}`;
            }
            return cleanPath;
          },
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              const apiKey = env.FAST2SMS_API_KEY || env.VITE_FAST2SMS_API_KEY;
              if (apiKey) {
                proxyReq.setHeader('Authorization', apiKey);
              }
            });
          },
        },
      },
    },
    assetsInclude: ['**/*.svg', '**/*.csv'],
  };
});
