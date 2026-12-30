import {hosted} from './hosted';
import {BrowserDesk} from './BrowserDesk';
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './styles.css';
import { Home } from './Site';
import './typography.css';
import './motion.css';
import './navigation.css';
import './studio.css';
import './evidence-motion.css';
import './frame.css';
import './light.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode>{hosted ? <BrowserDesk/> : <Home />}</React.StrictMode>);
