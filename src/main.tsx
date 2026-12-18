import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ClerkRootProvider } from './lib/clerk.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ClerkRootProvider>
    <App />
  </ClerkRootProvider>
);
