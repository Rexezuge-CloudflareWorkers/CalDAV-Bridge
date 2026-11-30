import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { configureClassMerge } from '@rexezuge/web';
import { twMerge } from 'tailwind-merge';
import SpaApp from './SpaApp';
import './globals.css';

// Register Tailwind's merger once; the kit's `cn` (Button, Card, Input ...) then resolves class conflicts with it.
configureClassMerge(twMerge);

createRoot(document.querySelector('#root') as HTMLElement).render(
  <StrictMode>
    <SpaApp />
  </StrictMode>,
);
