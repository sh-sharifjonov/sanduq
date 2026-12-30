import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './theme.css';
import './controls.css'; // the control kit wins over the per-screen CSS
import './flows.css'; // last: 3.0 flows (welcome, unlock, settings, recovery dialogs)
import './motion.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
