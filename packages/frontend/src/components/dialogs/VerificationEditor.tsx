import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { VerificationConfig } from '@graphiteweaver/shared';
import {
  createVerificationOption,
  deriveVerificationOptionPorts,
  isReservedVerificationHandle,
} from '@graphiteweaver/shared';
import { useGraphStore } from '../../stores/graphStore';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { validateVerificationConfig } from '../../utils/verification';

interface VerificationEditorProps {
  nodeId: string;
  isOpen: boolean;
  onClose: () => void;
}

/**
 * T148: the editor is opened from inside a React Flow node, whose CSS
 * `transform` would otherwise become the containing block for the dialog's
 * fixed-position overlay. Portal the dialog to the body so it is
 * viewport-relative (and falls back to inline markup during SSR).
 */
function VerificationDialogPortal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
}

/**
 * FR-065/FR-069: author exactly one question with 2-16 options, an optional
 * correct option, a success threshold, and a confidence floor. Option ids are
 * system-generated and immutable; only labels are editable.
 */
export function VerificationEditor({ nodeId, isOpen, onClose }: VerificationEditorProps) {
  const data = useGraphStore(state => state.nodes.find(node => node.id === nodeId)?.data) as
    Record<string, unknown> | undefined;
  const updateNode = useGraphStore(state => state.updateNode);
  const removeVerificationOption = useGraphStore(state => state.removeVerificationOption);
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; label: string } | null>(null);

  const config = data as unknown as VerificationConfig | undefined;
  const validation = useMemo(
    () => (config ? validateVerificationConfig(config) : { valid: false, errors: ['No node'] }),
    [config]
  );

  if (!isOpen || !config?.question) return null;

  const options = config.question.options ?? [];

  const applyPatch = (patch: Partial<VerificationConfig>) => {
    const nextConfig = { ...config, ...patch } as VerificationConfig;
    updateNode(nodeId, {
      data: {
        ...patch,
        dynamicPorts: { outputs: deriveVerificationOptionPorts(nextConfig) },
      },
    } as Partial<import('@graphiteweaver/shared').Node>);
  };

  const updateQuestion = (questionPatch: Partial<VerificationConfig['question']>) => {
    const nextQuestion = { ...config.question, ...questionPatch };
    const nextConfig = { ...config, question: nextQuestion } as VerificationConfig;
    updateNode(nodeId, {
      data: {
        question: nextQuestion,
        dynamicPorts: { outputs: deriveVerificationOptionPorts(nextConfig) },
      },
    } as Partial<import('@graphiteweaver/shared').Node>);
  };

  const updateOptionLabel = (optionId: string, label: string) => {
    updateQuestion({
      options: options.map(option => (option.id === optionId ? { ...option, label } : option)),
    });
  };

  const addOption = () => {
    if (options.length >= 16) return;
    const option = createVerificationOption(`Option ${options.length + 1}`);
    updateQuestion({ options: [...options, option] });
  };

  const requestRemove = (optionId: string, label: string) => {
    if (options.length <= 2) return;
    setPendingRemoval({ id: optionId, label });
  };

  const confirmRemove = () => {
    if (!pendingRemoval) return;
    removeVerificationOption(nodeId, pendingRemoval.id);
    setPendingRemoval(null);
  };

  return (
    <VerificationDialogPortal>
      <Modal isOpen={isOpen} onClose={onClose} title="Edit verification question" size="lg">
        <div className="space-y-4" data-testid="verification-editor">
          <div>
            <label
              htmlFor="verification-prompt"
              className="block text-sm font-medium text-foreground"
            >
              Question
            </label>
            <textarea
              id="verification-prompt"
              value={config.question.prompt}
              onChange={event => updateQuestion({ prompt: event.target.value })}
              rows={2}
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-medium text-foreground">
                Options ({options.length}/16)
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={addOption}
                disabled={options.length >= 16}
              >
                Add option
              </Button>
            </div>
            <ul className="space-y-2">
              {options.map((option, index) => {
                const reserved = isReservedVerificationHandle(option.id);
                return (
                  <li key={option.id} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`correct-${nodeId}`}
                      checked={config.correctOptionId === option.id}
                      onChange={() => applyPatch({ correctOptionId: option.id })}
                      aria-label={`Mark ${option.label || `option ${index + 1}`} correct`}
                    />
                    <input
                      type="text"
                      value={option.label}
                      onChange={event => updateOptionLabel(option.id, event.target.value)}
                      aria-label={`Option ${index + 1} label`}
                      className="flex-1 rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
                    />
                    <span className="truncate text-[10px] text-muted-foreground" title={option.id}>
                      {reserved ? `reserved: ${option.id}` : option.id}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => requestRemove(option.id, option.label)}
                      disabled={options.length <= 2}
                      aria-label={`Remove ${option.label || `option ${index + 1}`}`}
                    >
                      Remove
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Threshold (ratio 0-1)"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={String(config.threshold)}
              onChange={event => applyPatch({ threshold: Number(event.target.value) })}
            />
            <Input
              label="Min confidence (0 disables)"
              type="number"
              min={0}
              max={100}
              step={1}
              value={String(config.minConfidence)}
              onChange={event => applyPatch({ minConfidence: Number(event.target.value) })}
            />
          </div>

          {pendingRemoval && (
            <div
              role="alertdialog"
              aria-label="Confirm option removal"
              className="rounded border border-destructive/50 bg-destructive/10 p-3 text-sm"
            >
              <p className="text-foreground">
                Remove “{pendingRemoval.label}” and its connections?
              </p>
              <div className="mt-2 flex gap-2">
                <Button type="button" size="sm" variant="danger" onClick={confirmRemove}>
                  Remove
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setPendingRemoval(null)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {!validation.valid && (
            <ul className="space-y-1 text-xs text-destructive" role="alert">
              {validation.errors.map(error => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          )}

          <div className="flex justify-end">
            <Button type="button" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
    </VerificationDialogPortal>
  );
}
