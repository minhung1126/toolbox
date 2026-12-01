import { describe, expect, it } from 'vitest';
import { normalizeSpreadsheetInput } from './spreadsheetInput';

describe('normalizeSpreadsheetInput', () => {
  it.each([
    ['https://docs.google.com/spreadsheets/d/1AbC-dEf_123/edit?gid=0#gid=0', '1AbC-dEf_123'],
    ['https://docs.google.com/spreadsheets/u/0/d/1AbC-dEf_123/edit', '1AbC-dEf_123'],
    ['docs.google.com/spreadsheets/d/1AbC-dEf_123/edit', '1AbC-dEf_123'],
    [' \u200b1AbC-dEf_123\ufeff ', '1AbC-dEf_123'],
    ['', ''],
    [null, ''],
    [undefined, ''],
    ['https://example.com/edit', 'https://example.com/edit'],
    [
      'https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pubhtml',
      'https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pubhtml',
    ],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizeSpreadsheetInput(input)).toBe(expected);
  });
});
