import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { requestPersistence } from './lib/db';
import { applyTheme, loadTheme } from './prefs';
import './styles.css';

applyTheme(loadTheme());
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(loadTheme()));

// Pyydetään pysyvä tallennus, jotta selain ei siivoa dataa tilan loppuessa.
requestPersistence().catch(() => {});

// Service worker: sovellus toimii offline-tilassa ensimmäisen latauksen jälkeen ja päivittyy itsestään.
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
