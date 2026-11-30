/**
 * scripts/check-contrast.mjs
 *
 * Token-level contrast gate for the Harness graph editor theme.
 *
 * Parses the light (`:root`) and dark (`.dark`) HSL token blocks in
 * `src/styles/globals.css`, asserts that every required token is declared,
 * computes WCAG 2.1 relative-luminance contrast ratios for a declared set of
 * foreground/background and stroke/surface pairs, and exits non-zero when:
 *   - a required token is missing, or
 *   - any declared pair falls below its threshold (4.5:1 normal text,
 *     3:1 non-text strokes/icons/borders/focus rings) in either theme.
 *
 * Usage: node scripts/check-contrast.mjs
 */

import { readFileSync } from 'fs';

const CSS_PATH = new URL('../src/styles/globals.css', import.meta.url).pathname;

// Required token names the theme contract depends on (data-model.md
// ThemeTokenSet). Missing any of these is a hard failure.
const REQUIRED_TOKENS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'connection-text',
  'connection-numeric',
  'connection-structured',
  'connection-collection',
  'connection-unknown',
  'condition-badge-background',
  'condition-badge-foreground',
  'status-idle',
  'status-queued',
  'status-running',
  'status-completed',
  'status-failed',
  'status-waiting',
  'status-retrying',
  'status-skipped',
  'canvas-grid',
  'canvas-selection',
  'canvas-minimap',
];

// Declared pairs to check. Each entry is [foregroundToken, backgroundToken,
// minContrast, description]. minContrast 4.5 covers normal text and condition
// badge text; 3.0 covers non-text strokes, icons, borders, focus rings.
const PAIRS = [
  // Normal text ≥ 4.5:1
  ['foreground', 'background', 4.5, 'normal text on background'],
  ['card-foreground', 'card', 4.5, 'normal text on card'],
  ['popover-foreground', 'popover', 4.5, 'normal text on popover'],
  ['muted-foreground', 'muted', 4.5, 'muted text on muted surface'],
  ['primary-foreground', 'primary', 4.5, 'primary-foreground on primary'],
  ['secondary-foreground', 'secondary', 4.5, 'secondary-foreground on secondary'],
  ['destructive-foreground', 'destructive', 4.5, 'destructive-foreground on destructive'],
  ['condition-badge-foreground', 'condition-badge-background', 4.5, 'condition badge text'],
  // Non-text ≥ 3:1
  ['border', 'background', 3.0, 'border on background'],
  ['input', 'background', 3.0, 'input on background'],
  ['ring', 'background', 3.0, 'focus ring on background'],
  ['connection-text', 'background', 3.0, 'text connection stroke on canvas'],
  ['connection-numeric', 'background', 3.0, 'numeric connection stroke on canvas'],
  ['connection-structured', 'background', 3.0, 'structured connection stroke on canvas'],
  ['connection-collection', 'background', 3.0, 'collection connection stroke on canvas'],
  ['connection-unknown', 'background', 3.0, 'unknown connection stroke on canvas'],
  ['canvas-grid', 'background', 3.0, 'canvas grid on background'],
  ['canvas-selection', 'background', 3.0, 'canvas selection on background'],
];

function parseHsl(value) {
  // Accept "h h% s% l%" (with or without the hsl() wrapper).
  const cleaned = String(value)
    .replace(/hsl\s*\(/i, '')
    .replace(/\)/, '')
    .replace(/%/g, '')
    .trim();
  const parts = cleaned.split(/\s+/).map(Number);
  if (parts.length < 3 || parts.some(p => Number.isNaN(p))) {
    return null;
  }
  return { h: parts[0], s: parts[1] / 100, l: parts[2] / 100 };
}

// Convert an HSL triplet to linear RGB (0..1).
function hslToRgb({ h, s, l }) {
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h / 360 + 1 / 3);
    g = hue2rgb(p, q, h / 360);
    b = hue2rgb(p, q, h / 360 - 1 / 3);
  }
  return { r, g, b };
}

// WCAG relative luminance of linear RGB.
function relativeLuminance({ r, g, b }) {
  const linear = c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrastRatio(l1, l2) {
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

// Extract the HSL value of a CSS variable from a declaration block source.
function tokenValue(css, variable) {
  const regex = new RegExp(`--${variable}\\s*:\\s*([^;]+)`, 'i');
  const match = css.match(regex);
  return match ? match[1].trim() : null;
}

function extractThemeTokens(css, themeSelector) {
  // Grab the contents of the `:root { ... }` or `.dark { ... }` block.
  const blockRegex = new RegExp(`${themeSelector}\\s*\\{([^}]*)\\}`, 's');
  const blockMatch = css.match(blockRegex);
  if (!blockMatch) return {};
  const block = blockMatch[1];
  const tokens = {};
  for (const token of REQUIRED_TOKENS) {
    const value = tokenValue(block, token);
    if (value) tokens[token] = value;
  }
  return tokens;
}

function main() {
  let css;
  try {
    css = readFileSync(CSS_PATH, 'utf8');
  } catch (error) {
    console.error(`[check-contrast] cannot read ${CSS_PATH}: ${error.message}`);
    process.exit(1);
  }

  const light = extractThemeTokens(css, ':root');
  const dark = extractThemeTokens(css, '.dark');

  const failures = [];

  // 1. Assert every required token is declared in both themes.
  for (const theme of ['light', 'dark']) {
    const tokens = theme === 'light' ? light : dark;
    for (const token of REQUIRED_TOKENS) {
      if (!(token in tokens)) {
        failures.push(`missing token --${token} in ${theme} theme`);
      }
    }
  }

  // 2. Compute contrast ratios for every declared pair in both themes.
  for (const theme of ['light', 'dark']) {
    const tokens = theme === 'light' ? light : dark;
    for (const [fgToken, bgToken, min, description] of PAIRS) {
      const fg = tokens[fgToken];
      const bg = tokens[bgToken];
      if (!fg || !bg) {
        failures.push(`${theme}: cannot check "${description}" (missing ${fgToken} or ${bgToken})`);
        continue;
      }
      const fgRgb = hslToRgb(parseHsl(fg));
      const bgRgb = hslToRgb(parseHsl(bg));
      if (!fgRgb || !bgRgb) {
        failures.push(`${theme}: invalid HSL for "${description}"`);
        continue;
      }
      const ratio = contrastRatio(relativeLuminance(fgRgb), relativeLuminance(bgRgb));
      if (ratio < min - 1e-6) {
        failures.push(
          `${theme}: "${description}" contrast ${ratio.toFixed(2)}:1 below ${min}:1 threshold`,
        );
      } else {
        console.log(
          `[check-contrast] ${theme}: ${description} = ${ratio.toFixed(2)}:1 (pass)`,
        );
      }
    }
  }

  if (failures.length > 0) {
    console.error(`[check-contrast] FAILED with ${failures.length} issue(s):`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }

  console.log(`[check-contrast] all ${PAIRS.length} pairs pass in both themes.`);
  process.exit(0);
}

// `import.meta.url` path is a file URL; normalize for Windows paths.
main();
