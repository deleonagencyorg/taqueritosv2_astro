import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import vercel from '@astrojs/vercel';
import react from '@astrojs/react';

// Get site URL from environment or use default
const SITE_URL = process.env.SITE_URL || 'https://www.taqueritos.com';

export default defineConfig({
  adapter: vercel({
    isr: {
      expiration: 60,
      exclude: [/^\/api\//, /^\/((es|en)\/)?gaming\/?$/],
    },
    webAnalytics: {
      enabled: true,
    },
  }),
  output: 'server',
  site: SITE_URL,
  trailingSlash: 'ignore',
  vite: {
    server: {
      watch: {
        ignored: ['**/public/games/**'],
      },
    },
  },
  integrations: [
    react(),
    tailwind({
      // Configuración explícita de Tailwind
      config: { path: './tailwind.config.js' },
      // Asegurarse de que Tailwind se aplique a todos los archivos
      applyBaseStyles: true,
    }),
  ],
});