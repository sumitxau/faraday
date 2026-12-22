import React from 'react';
import ReactDOM from 'react-dom/client';
import { AppShell } from '../../src/components/AppShell';
import { initTheme } from '../../src/lib/theme';
import '../../src/styles/app.css';

// Apply saved theme synchronously before mount to prevent any flash.
initTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppShell mode="sidepanel" />
  </React.StrictMode>,
);
