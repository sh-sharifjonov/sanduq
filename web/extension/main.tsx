import { createRoot } from 'react-dom/client';
import { workerVaultService } from '../src/vault/vaultService';
import { Popup } from './Popup';
import '../src/theme.css';
import '../src/controls.css';
import './popup.css';

document.addEventListener('contextmenu', (e) => e.preventDefault()); // the browser's menu; Ctrl+C / Ctrl+V still work
createRoot(document.getElementById('root')!).render(<Popup vaults={workerVaultService} />);
