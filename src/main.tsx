import '@mantine/core/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import './index.css';
import { routerBasename } from './routerBasename';
import { progressStore } from './storage/progressStore';

declare global {
  interface Window {
    /** Dev builds only (STO-C12): a parsed progress file to import before the app first renders. */
    __importProgress?: unknown;
  }
}

const basename = routerBasename(import.meta.env.BASE_URL);

/** STO-C12: imports the file the e2e specs left in `window.__importProgress`, if any. Dev builds only. */
async function importProgressAtStart() {
  if (!import.meta.env.DEV || window.__importProgress === undefined) return;
  const file = window.__importProgress;
  delete window.__importProgress;
  try {
    await progressStore.importProgress(file);
  } catch (error) {
    console.error('[startup] Importing the progress at start failed', error);
  }
}

void importProgressAtStart().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter basename={basename}>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
});
