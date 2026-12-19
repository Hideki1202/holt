import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { RefreshProvider, ToastProvider } from './state';
import './vendor/liquid-glass/liquid-glass.css';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

createRoot(root).render(
  <StrictMode>
    <ToastProvider>
      <RefreshProvider>
        <App />
      </RefreshProvider>
    </ToastProvider>
  </StrictMode>,
);
