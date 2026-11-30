/**
 * Browser-compatible entry point for @graphiteweaver/shared.
 * Re-exports all types and browser-compatible utilities.
 */

// Re-export all types (these are pure TypeScript, no Node.js dependencies)
export * from './types/index.js';
export * from './constants/index.js';
export * from './schemas/index.js';

// Re-export browser-compatible utils
export * from './utils/index-browser.js';
