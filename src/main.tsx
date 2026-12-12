import { createRoot } from 'react-dom/client';

import App from './App';
import { applyReduceMotion, loadSettings } from './storage/settings';
import './styles/global.css';

applyReduceMotion(loadSettings().reduceMotion);

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

createRoot(container).render(<App />);
