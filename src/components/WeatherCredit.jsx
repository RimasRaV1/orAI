import { useLanguage } from '../lang/Language.jsx';
import React from 'react';

export default function WeatherCredit() {
  const { t } = useLanguage();
  return (
    <a className="data-source" href="https://open-meteo.com/" target="_blank"
       rel="noopener noreferrer" title={t('Orų duomenys iš Open-Meteo (CC BY 4.0)')}>
      Open-Meteo
    </a>
  );
}
