import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Faraday',
    description: 'Minimal zero-telemetry local-only UI for Ollama.',
    permissions: ['sidePanel', 'storage', 'activeTab', 'scripting'],
    host_permissions: ['http://127.0.0.1:11434/*', 'http://localhost:11434/*'],
    action: {
      default_title: 'Open Faraday',
    },
  },
});
