import React from 'react';
import ReactDOM from 'react-dom/client';
import { LanguageProvider } from './lang/Language.jsx';
import App from './App.jsx';
import './styles/app.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LanguageProvider><App /></LanguageProvider>
  </React.StrictMode>
);
