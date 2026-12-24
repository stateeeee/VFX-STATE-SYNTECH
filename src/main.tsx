import {StrictMode, useState} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import IntroSplash, {shouldPlayIntro} from './components/IntroSplash.tsx';
import './index.css';
import {startLedSync} from './lib/ledSync.ts';
import {installGlass} from './lib/liquidGlass.ts';
import './components/liquidGlass.css';

startLedSync();
installGlass();

/* A file dropped outside a drop zone must not make the browser open it in place of the
   app. Drop zones call preventDefault themselves before the event gets here. */
function guardFileDrop(e: DragEvent) {
  if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  if (e.type === 'dragover') e.dataTransfer.dropEffect = 'none';
}
window.addEventListener('dragover', guardFileDrop);
window.addEventListener('drop', guardFileDrop);

/* The app mounts at once; the intro (desktop app only) plays on top of it and
   removes itself — see IntroSplash.tsx. */
function Root() {
  const [intro, setIntro] = useState(shouldPlayIntro);
  return (
    <>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
      {intro && <IntroSplash onDone={() => setIntro(false)} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
