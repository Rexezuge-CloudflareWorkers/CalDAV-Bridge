import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import SpaApp from './SpaApp';
import './globals.css';

createRoot(document.querySelector('#root') as HTMLElement).render(
  <StrictMode>
    <SpaApp />
  </StrictMode>,
);
