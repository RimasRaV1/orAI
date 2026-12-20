import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { initialLanguage, translate } from './translate.js';

const Language = createContext(null);
const key = 'orai:language:v1';

function readLanguage() {
  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Private browsing. */ }
  return initialLanguage(new URLSearchParams(location.search).get('lang'), saved);
}

export function LanguageProvider({ children }) {
  const [language, update] = useState(readLanguage);
  const setLanguage = useCallback(next => {
    if (next === 'en' || next === 'lt') update(next);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem(key, language); } catch { /* Native settings still persist. */ }
  }, [language]);
  const value = useMemo(() => ({
    language, setLanguage, t: text => translate(text, language),
  }), [language, setLanguage]);
  return <Language.Provider value={value}>{children}</Language.Provider>;
}

export function useLanguage() {
  return useContext(Language);
}
