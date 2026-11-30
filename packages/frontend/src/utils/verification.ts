import type { SemifConfig, VerificationConfig, VerificationOption } from '@graphiteweaver/shared';
import {
  createVerificationOption,
  isReservedOptionHandle,
  isReservedSemifHandle,
  isReservedVerificationHandle,
} from '@graphiteweaver/shared';

export interface VerificationValidation {
  valid: boolean;
  errors: string[];
}

/** FR-065/FR-069: question/option validation shared by authoring and tests. */
export function validateVerificationConfig(config: VerificationConfig): VerificationValidation {
  const errors: string[] = [];
  const question = config?.question;
  if (!question) {
    return { valid: false, errors: ['A verification question is required'] };
  }
  if (!question.prompt || question.prompt.trim().length === 0) {
    errors.push('The question prompt is required');
  }
  const options = question.options ?? [];
  if (options.length < 2 || options.length > 16) {
    errors.push(`A question must have between 2 and 16 options (received ${options.length})`);
  }
  const seen = new Set<string>();
  for (const option of options) {
    if (!option.id) {
      errors.push('Every option needs a system-generated id');
    } else if (isReservedVerificationHandle(option.id)) {
      errors.push(`Option id '${option.id}' is reserved and cannot be used as a handle`);
    } else if (seen.has(option.id)) {
      errors.push(`Option id '${option.id}' is duplicated`);
    }
    seen.add(option.id);
    if (!option.label || option.label.trim().length === 0) {
      errors.push('Every option needs a label');
    }
  }
  if (config.correctOptionId && !options.some(option => option.id === config.correctOptionId)) {
    errors.push('The correct option must be one of the configured options');
  }
  if (typeof config.threshold !== 'number' || config.threshold < 0 || config.threshold > 1) {
    errors.push('The threshold must be a ratio between 0 and 1');
  }
  if (
    typeof config.minConfidence !== 'number' ||
    config.minConfidence < 0 ||
    config.minConfidence > 100
  ) {
    errors.push('The minimum confidence must be between 0 and 100');
  }
  return { valid: errors.length === 0, errors };
}

export interface VerificationSanitizeResult {
  config: VerificationConfig;
  errors: string[];
}

/**
 * FR-065/FR-069: repair a loaded Verification config so the canvas never
 * exposes fewer than two options, reserved/duplicate ids, or out-of-range
 * settings. Every repair is reported to the caller.
 */
export function sanitizeVerificationConfig(config: VerificationConfig): VerificationSanitizeResult {
  const errors: string[] = [];
  const question = config.question;
  const options: VerificationOption[] = [];
  const seen = new Set<string>();

  for (const option of question?.options ?? []) {
    if (!option?.id) {
      errors.push('Dropped an option without an id');
      continue;
    }
    if (isReservedVerificationHandle(option.id)) {
      errors.push(`Dropped option with reserved id '${option.id}'`);
      continue;
    }
    if (seen.has(option.id)) {
      errors.push(`Dropped duplicate option id '${option.id}'`);
      continue;
    }
    seen.add(option.id);
    options.push({
      id: option.id,
      label: option.label?.trim() || `Option ${options.length + 1}`,
    });
  }

  if (options.length > 16) {
    errors.push(`Removed ${options.length - 16} option(s) beyond the 16-option limit`);
    options.length = 16;
  }
  while (options.length < 2) {
    const option = createVerificationOption(`Option ${options.length + 1}`);
    options.push(option);
    errors.push('Added a default option to reach the 2-option minimum');
  }

  const correctOptionId =
    config.correctOptionId && options.some(option => option.id === config.correctOptionId)
      ? config.correctOptionId
      : undefined;
  if (config.correctOptionId && !correctOptionId) {
    errors.push('Cleared a correct option that is not in the option list');
  }

  const threshold =
    typeof config.threshold === 'number' && config.threshold >= 0 && config.threshold <= 1
      ? config.threshold
      : 0.5;
  if (threshold !== config.threshold) {
    errors.push('Reset an out-of-range threshold to 0.5');
  }
  const minConfidence =
    typeof config.minConfidence === 'number' &&
    config.minConfidence >= 0 &&
    config.minConfidence <= 100
      ? config.minConfidence
      : 0;
  if (minConfidence !== config.minConfidence) {
    errors.push('Reset an out-of-range minimum confidence to 0');
  }

  return {
    config: {
      ...config,
      question: {
        id: question?.id || `question-${Date.now().toString(36)}`,
        prompt: question?.prompt?.trim() || 'Verification question',
        options,
      },
      ...(correctOptionId ? { correctOptionId } : { correctOptionId: undefined }),
      threshold,
      minConfidence,
    },
    errors,
  };
}

export interface SemifSanitizeResult {
  config: SemifConfig;
  errors: string[];
}

/** FR-086/FR-090: validate a SemIf Decision config (no correct option or threshold). */
export function validateSemifConfig(config: SemifConfig): VerificationValidation {
  const errors: string[] = [];
  const question = config?.question;
  if (!question) return { valid: false, errors: ['A decision question is required'] };
  if (!question.prompt || question.prompt.trim().length === 0) {
    errors.push('The question prompt is required');
  }
  const options = question.options ?? [];
  if (options.length < 2 || options.length > 16) {
    errors.push(`A decision must have between 2 and 16 options (received ${options.length})`);
  }
  const seen = new Set<string>();
  for (const option of options) {
    if (!option.id) {
      errors.push('Every option needs a system-generated id');
    } else if (isReservedOptionHandle('semif', option.id)) {
      errors.push(`Option id '${option.id}' is reserved and cannot be used as a handle`);
    } else if (seen.has(option.id)) {
      errors.push(`Option id '${option.id}' is duplicated`);
    }
    seen.add(option.id);
    if (!option.label || option.label.trim().length === 0) {
      errors.push('Every option needs a label');
    }
  }
  if (
    typeof config.minConfidence !== 'number' ||
    config.minConfidence < 0 ||
    config.minConfidence > 100
  ) {
    errors.push('The minimum confidence must be between 0 and 100');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * FR-086/FR-145: repair a loaded or pasted SemIf Decision config so reserved or
 * duplicate ids and invalid option counts cannot re-enter the canvas.
 */
export function sanitizeSemifConfig(config: SemifConfig): SemifSanitizeResult {
  const errors: string[] = [];
  const question = config?.question;
  const options: VerificationOption[] = [];
  const seen = new Set<string>();

  for (const option of question?.options ?? []) {
    if (!option?.id) {
      errors.push('Dropped an option without an id');
      continue;
    }
    if (isReservedSemifHandle(option.id)) {
      errors.push(`Dropped option with reserved id '${option.id}'`);
      continue;
    }
    if (seen.has(option.id)) {
      errors.push(`Dropped duplicate option id '${option.id}'`);
      continue;
    }
    seen.add(option.id);
    options.push({ id: option.id, label: option.label?.trim() || `Option ${options.length + 1}` });
  }

  if (options.length > 16) {
    errors.push(`Removed ${options.length - 16} option(s) beyond the 16-option limit`);
    options.length = 16;
  }
  while (options.length < 2) {
    options.push(createVerificationOption(`Option ${options.length + 1}`));
    errors.push('Added a default option to reach the 2-option minimum');
  }

  const minConfidence =
    typeof config?.minConfidence === 'number' &&
    config.minConfidence >= 0 &&
    config.minConfidence <= 100
      ? config.minConfidence
      : 0;
  if (minConfidence !== config?.minConfidence) {
    errors.push('Reset an out-of-range minimum confidence to 0');
  }

  return {
    config: {
      ...config,
      question: {
        id: question?.id || `question-${Date.now().toString(36)}`,
        prompt: question?.prompt?.trim() || 'Decision question',
        options,
      },
      minConfidence,
    },
    errors,
  };
}
