import { describe, expect, it } from 'vitest';
import { templateParam } from './customer-text.rules.js';

describe('templateParam (BC-078)', () => {
  it('drops line breaks and tabs and long runs of spaces that Meta refuses in a template parameter', () => {
    expect(templateParam('דנה\nכהן')).toBe('דנה כהן');
    expect(templateParam('\tא      ב ')).toBe('א   ב');
  });
});
