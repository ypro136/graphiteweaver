import { describe, it, expect } from 'vitest';
import { familyFromType, familyStyle, styleForType, CONDITION_BADGES, CONDITION_GLYPHS } from '../src/utils/connection-style';

describe('connection-style family mapping', () => {
  it.each([
    ['string', 'text'],
    ['number', 'numeric'],
    ['object', 'structured'],
    ['array', 'collection'],
    ['custom', 'unknown'],
    [undefined, 'unknown'],
  ])('maps %s to %s', (input, expected) => {
    expect(familyFromType(input)).toBe(expected);
  });
});

describe('familyStyle', () => {
  it('returns token, marker, line and form for each family', () => {
    expect(familyStyle('text')).toMatchObject({
      family: 'text',
      colorToken: '--connection-text',
      marker: 'filled-circle',
      line: 'solid',
      form: 'value',
    });
    expect(familyStyle('numeric')).toMatchObject({
      family: 'numeric',
      colorToken: '--connection-numeric',
      marker: 'filled-square',
      line: 'solid',
      form: 'value',
    });
    expect(familyStyle('structured')).toMatchObject({
      family: 'structured',
      colorToken: '--connection-structured',
      marker: 'diamond',
      line: 'double',
      form: 'structured',
    });
    expect(familyStyle('collection')).toMatchObject({
      family: 'collection',
      colorToken: '--connection-collection',
      marker: 'stacked-bars',
      line: 'dashed',
      form: 'collection',
    });
    expect(familyStyle('unknown')).toMatchObject({
      family: 'unknown',
      colorToken: '--connection-unknown',
      marker: 'hollow-ring',
      line: 'dash-dot',
      form: 'unknown',
    });
  });
});

describe('styleForType', () => {
  it('derives family style from a raw port type', () => {
    expect(styleForType('string').family).toBe('text');
    expect(styleForType('object').family).toBe('structured');
    expect(styleForType(undefined).family).toBe('unknown');
  });
});

describe('condition badges', () => {
  it('covers all four conditions with glyphs and accessible text', () => {
    expect(CONDITION_BADGES).toHaveLength(4);
    expect(CONDITION_GLYPHS.success).toBe('✓');
    expect(CONDITION_GLYPHS.failure).toBe('✗');
    expect(CONDITION_GLYPHS.retry).toBe('⟳');
    expect(CONDITION_GLYPHS.always).toBe('→');
    for (const badge of CONDITION_BADGES) {
      expect(typeof badge.glyph).toBe('string');
      expect(typeof badge.label).toBe('string');
      expect(badge.label.length).toBeGreaterThan(0);
    }
  });
});
