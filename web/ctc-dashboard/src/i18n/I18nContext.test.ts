import { describe, it, expect } from 'vitest';
import { dict } from './I18nContext';

describe('I18nContext bilingual dictionary', () => {
  it('maintains 100% key parity between English (en) and Persian (fa)', () => {
    const enKeys = Object.keys(dict.en).sort();
    const faKeys = Object.keys(dict.fa).sort();
    expect(faKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(80);
  });

  it('has non-empty trimmed translations for every key in both languages', () => {
    for (const [k, v] of Object.entries(dict.en)) {
      expect(v.trim().length, `en.${k} is empty`).toBeGreaterThan(0);
    }
    for (const [k, v] of Object.entries(dict.fa)) {
      expect(v.trim().length, `fa.${k} is empty`).toBeGreaterThan(0);
    }
  });
});
