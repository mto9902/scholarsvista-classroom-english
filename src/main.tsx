import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/classroom.css';
import { App } from './App';

import { HowItWorks } from './components/HowItWorks';

const guide = window.location.pathname.replace(/\/$/, '') === '/how-it-works';
if (guide) document.title = 'How the app works | Classroom English';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {guide ? <HowItWorks /> : <App />}
  </StrictMode>
);
