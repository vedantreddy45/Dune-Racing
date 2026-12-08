import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initHarborPhysics } from './game/harborPhysics';

initHarborPhysics().then(() => createRoot(document.getElementById('root')!).render(<App />))
  .catch((error) => {
    console.error(error);
    document.getElementById('root')!.textContent = 'The racing engine could not load. Reload to try again.';
  });
