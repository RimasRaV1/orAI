import english from './en.json' with { type: 'json' };

export function initialLanguage(requested, saved) {
  const value = ['en', 'lt'].includes(requested) ? requested : saved;
  return value === 'lt' ? 'lt' : 'en';
}

// Keep the weather engine's source labels stable across language switches.
// Translate only displayed labels, never search input, IDs or control values.
export function translate(value, language) {
  if (language !== 'en' || typeof value !== 'string') return value;
  if (Object.hasOwn(english, value)) return english[value];
  const snow = value.match(/^(Sniegas|Plonas sniegas) ([0-9.,]+) cm$/);
  if (snow) return english[snow[1]] + ' ' + snow[2].replace(',', '.') + ' cm';
  const error = value.match(/^(.+) (\(HTTP \d+\))$/);
  if (error && Object.hasOwn(english, error[1])) return english[error[1]] + ' ' + error[2];
  return value;
}
