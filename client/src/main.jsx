import React from 'react';
import { createRoot } from 'react-dom/client';
import './lib/theme.js';
import App from './App.jsx';
import { I18nProvider } from './lib/i18n.react.jsx';
import './styles.css';

// globalization (v2.7.0): same-origin /api/i18n; nothing changes on screen until the user picks a language
createRoot(document.getElementById('root')).render(<I18nProvider apiBase=""><App /></I18nProvider>);
