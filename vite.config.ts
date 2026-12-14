import tailwindcss from '@tailwindcss/vite';
import legacy from '@vitejs/plugin-legacy';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function oklchToRgb(lRaw: string, cRaw: string, hRaw: string, alphaRaw?: string): string {
  const L = lRaw.endsWith('%') ? parseFloat(lRaw) / 100 : parseFloat(lRaw);
  const C = parseFloat(cRaw);
  const H = parseFloat(hRaw);
  if (!Number.isFinite(L) || !Number.isFinite(C) || !Number.isFinite(H)) {
    return `oklch(${lRaw} ${cRaw} ${hRaw}${alphaRaw ? ` / ${alphaRaw}` : ''})`;
  }
  const hRad = (H * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const toByte = (v: number): number => {
    const clamped = Math.max(0, Math.min(1, v));
    const gamma =
      clamped <= 0.0031308
        ? 12.92 * clamped
        : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(gamma * 255)));
  };

  const r = toByte(lr);
  const g = toByte(lg);
  const bl = toByte(lb);

  if (alphaRaw) {
    const alpha = alphaRaw.endsWith('%')
      ? Math.max(0, Math.min(1, parseFloat(alphaRaw) / 100))
      : Math.max(0, Math.min(1, parseFloat(alphaRaw)));
    if (Number.isFinite(alpha)) {
      return `rgba(${r}, ${g}, ${bl}, ${alpha})`;
    }
  }
  return `rgb(${r}, ${g}, ${bl})`;
}

/**
 * Transforms Tailwind CSS v4 build output for full compatibility with older
 * Android 11 System WebView (Chrome 80+):
 * - Converts oklch() color variables/values into standard sRGB rgb()/rgba()
 * - Expands `inset: <val>` shorthand (Chrome 87+) to top/right/bottom/left
 * - Adds `vh` fallbacks before `dvh` units (Chrome 108+)
 * - Unwraps CSS Cascade Layers (`@layer`, Chrome 99+) in exact source order
 */
function makeCssChrome80Compatible(css: string): string {
  // 1. Convert oklch(L C H [/ alpha]) to sRGB rgb()/rgba()
  let out = css.replace(
    /oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+)(?:deg)?(?:\s*\/\s*([0-9.]+%?))?\s*\)/gi,
    (_m, l, c, h, a) => oklchToRgb(l, c, h, a)
  );

  // 2. Expand single-value `inset: <val>` shorthand for Chrome 80–86
  out = out.replace(
    /(^|[{;\s])inset\s*:\s*([^;{}]+?)(?=\s*[;}])/gi,
    (_m, prefix, val) => {
      const v = val.trim();
      return `${prefix}top:${v};right:${v};bottom:${v};left:${v}`;
    }
  );

  // 3. Add vh fallback before dvh units (e.g., height:100dvh -> height:100vh;height:100dvh)
  out = out.replace(
    /([a-z-]+)\s*:\s*([^;{}]*?)(\d+(?:\.\d+)?)dvh([^;{}]*)/gi,
    (match, prop, before, num, after) => {
      const fallback = `${prop}:${before}${num}vh${after}`;
      return `${fallback};${match}`;
    }
  );

  // 4. Remove bare layer order declarations: `@layer theme,base,components,utilities;`
  out = out.replace(/@layer\s+[^{;]+;/g, '');

  // 5. Unwrap `@layer <name> { ... }` blocks while preserving exact cascade order
  let result = '';
  let i = 0;
  const len = out.length;
  while (i < len) {
    if (out.startsWith('@layer', i)) {
      const braceIdx = out.indexOf('{', i);
      const semiIdx = out.indexOf(';', i);
      if (braceIdx !== -1 && (semiIdx === -1 || braceIdx < semiIdx)) {
        let depth = 1;
        let j = braceIdx + 1;
        while (j < len && depth > 0) {
          const ch = out[j];
          if (ch === '"' || ch === "'") {
            const quote = ch;
            j++;
            while (j < len && out[j] !== quote) {
              if (out[j] === '\\') j++;
              j++;
            }
          } else if (ch === '{') {
            depth++;
          } else if (ch === '}') {
            depth--;
          }
          j++;
        }
        if (depth === 0) {
          const inner = out.slice(braceIdx + 1, j - 1);
          result += makeCssChrome80Compatible(inner);
          i = j;
          continue;
        }
      }
    }
    result += out[i];
    i++;
  }

  return result;
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  const rawKey = (env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  const fallbackGeminiKey =
    rawKey && rawKey !== 'MY_GEMINI_API_KEY' ? rawKey : '';
  return {
    base: './',
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(fallbackGeminiKey),
    },
    plugins: [
      react(),
      tailwindcss(),
      legacy({
        targets: ['Chrome >= 80', 'Android >= 10'],
        modernTargets: ['Chrome >= 80', 'Android >= 10'],
        additionalLegacyPolyfills: ['regenerator-runtime/runtime'],
        modernPolyfills: true,
      }),
      VitePWA({
        registerType: 'autoUpdate',
        manifestFilename: 'manifest.json',
        includeAssets: [
          'favicon.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'SanviBoard',
          short_name: 'SanviBoard',
          description:
            'SanviBoard — Fast, ultra-responsive interactive flat panel whiteboard for S-Pen, touch, and desktop teaching.',
          theme_color: '#0f172a',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'any',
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
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,mjs}'],
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/generativelanguage\.googleapis\.com\/.*/i,
              handler: 'NetworkOnly',
              method: 'POST',
            },
            {
              urlPattern: /^https:\/\/generativelanguage\.googleapis\.com\/.*/i,
              handler: 'NetworkOnly',
              method: 'GET',
            },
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
      // Ensures built CSS renders cleanly on Android 11 System WebView (Chrome 80+)
      {
        name: 'chrome80-css-compat',
        apply: 'build',
        enforce: 'post',
        generateBundle(_options, bundle) {
          for (const chunk of Object.values(bundle)) {
            if (
              chunk.type === 'asset' &&
              chunk.fileName.endsWith('.css') &&
              typeof chunk.source === 'string'
            ) {
              chunk.source = makeCssChrome80Compatible(chunk.source);
            }
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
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
        },
      },
    ],
    build: {
      target: ['es2015', 'chrome80'],
      cssTarget: 'chrome80',
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
