import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { hydrateProjectFromEnv } from './stores/projectStore';
import { setupConsoleSecretScrubbing } from './utils/consoleScrubbing';
import './styles/globals.css';

// Constitution Security: scrub secrets from console output in dev mode so
// developers never leak API keys/tokens through browser devtools.
// ``import.meta.env`` is typed by Vite; cast explicitly to avoid a hard
// dependency on vite/client ambient types.
const isDev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
if (isDev) {
  setupConsoleSecretScrubbing();
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
    },
  },
});

// Global error handler to catch any unhandled errors
window.addEventListener('error', event => {
  console.error('Global error:', event.error);
});

window.addEventListener('unhandledrejection', event => {
  console.error('Unhandled rejection:', event.reason);
});

hydrateProjectFromEnv();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>
);
