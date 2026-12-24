import { createRoot } from 'react-dom/client';
import { workerVaultService } from '../src/vault/vaultService';
import { Popup } from './Popup';
import '../src/theme.css';
import '../src/controls.css';
import './popup.css';

createRoot(document.getElementById('root')!).render(<Popup vaults={workerVaultService} />);
