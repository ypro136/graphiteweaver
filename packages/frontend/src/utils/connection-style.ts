/**
 * utils/connection-style.ts
 *
 * Maps a source port type to one of five payload families and exports the
 * presentation metadata (CSS token names, marker kinds, line treatments, form
 * labels, and condition badge glyphs/labels) used to render the connection
 * visual language. Color and marker identify the payload family; the condition
 * badge identifies the branch decision. Condition meaning is never conveyed by
 * color alone.
 */

export type PayloadFamily = 'text' | 'numeric' | 'structured' | 'collection' | 'unknown';
export type FormLabel = 'value' | 'structured' | 'collection' | 'unknown';
export type MarkerKind =
  'filled-circle' | 'filled-square' | 'diamond' | 'stacked-bars' | 'hollow-ring';
export type LineTreatment = 'solid' | 'double' | 'dashed' | 'dash-dot';

export const CONDITION_GLYPHS: Record<'success' | 'failure' | 'retry' | 'always', string> = {
  success: '✓',
  failure: '✗',
  retry: '⟳',
  always: '→',
};

export const CONDITION_LABELS: Record<'success' | 'failure' | 'retry' | 'always', string> = {
  success: 'success',
  failure: 'failure',
  retry: 'retry',
  always: 'always',
};

/** Map a raw port type to its payload family (presentation-only). */
export function familyFromType(dataType: string | undefined): PayloadFamily {
  switch (dataType) {
    case 'string':
      return 'text';
    case 'number':
      return 'numeric';
    case 'object':
      return 'structured';
    case 'array':
      return 'collection';
    default:
      return 'unknown';
  }
}

export function familyLabel(family: PayloadFamily): string {
  switch (family) {
    case 'text':
      return 'Text';
    case 'numeric':
      return 'Numeric';
    case 'structured':
      return 'Structured';
    case 'collection':
      return 'Collection';
    case 'unknown':
      return 'Unknown';
  }
}

export function formLabel(family: PayloadFamily): FormLabel {
  switch (family) {
    case 'text':
    case 'numeric':
      return 'value';
    case 'structured':
      return 'structured';
    case 'collection':
      return 'collection';
    case 'unknown':
      return 'unknown';
  }
}

export interface FamilyStyle {
  family: PayloadFamily;
  label: string;
  form: FormLabel;
  colorToken: string;
  marker: MarkerKind;
  line: LineTreatment;
}

export const FAMILY_STYLES: Record<PayloadFamily, FamilyStyle> = {
  text: {
    family: 'text',
    label: 'Text',
    form: 'value',
    colorToken: '--connection-text',
    marker: 'filled-circle',
    line: 'solid',
  },
  numeric: {
    family: 'numeric',
    label: 'Numeric',
    form: 'value',
    colorToken: '--connection-numeric',
    marker: 'filled-square',
    line: 'solid',
  },
  structured: {
    family: 'structured',
    label: 'Structured',
    form: 'structured',
    colorToken: '--connection-structured',
    marker: 'diamond',
    line: 'double',
  },
  collection: {
    family: 'collection',
    label: 'Collection',
    form: 'collection',
    colorToken: '--connection-collection',
    marker: 'stacked-bars',
    line: 'dashed',
  },
  unknown: {
    family: 'unknown',
    label: 'Unknown',
    form: 'unknown',
    colorToken: '--connection-unknown',
    marker: 'hollow-ring',
    line: 'dash-dot',
  },
};

export function familyStyle(family: PayloadFamily): FamilyStyle {
  return FAMILY_STYLES[family];
}

export function styleForType(dataType: string | undefined): FamilyStyle {
  return familyStyle(familyFromType(dataType));
}

export interface ConditionBadge {
  condition: 'success' | 'failure' | 'retry' | 'always';
  glyph: string;
  label: string;
}

export const CONDITION_BADGES: ConditionBadge[] = [
  { condition: 'success', glyph: '✓', label: 'success' },
  { condition: 'failure', glyph: '✗', label: 'failure' },
  { condition: 'retry', glyph: '⟳', label: 'retry' },
  { condition: 'always', glyph: '→', label: 'always' },
];
