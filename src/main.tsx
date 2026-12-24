import React from 'react';
import { createRoot } from 'react-dom/client';
import './client/styles.css';
import { App } from './client/App';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
