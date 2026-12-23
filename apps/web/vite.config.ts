import react from '@vitejs/plugin-react';
import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Reads the client's source, so nothing has to be built first.
  resolve: { conditions: ['thawdesk-source', ...defaultClientConditions] },
  ssr: { resolve: { conditions: ['thawdesk-source', ...defaultServerConditions] } },
  build: { target: 'es2023', chunkSizeWarningLimit: 1200 },
});
