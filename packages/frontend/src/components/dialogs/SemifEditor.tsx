import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SemifConfig } from '@graphiteweaver/shared';
import { createVerificationOption, deriveVerificationOptionPorts } from '@graphiteweaver/shared';
import { useGraphStore } from '../../stores/graphStore';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { validateSemifConfig } from '../../utils/verification';

interface SemifEditorProps {
  nodeId: string;
  isOpen: boolean;
  onClose: () => void;
}

/** FR-090: the Decision editor must not expose a correct-option radio or threshold. */
function SemifDialogPortal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
}

/**
 * FR-086/FR-090: author exactly one routing question with 2-16 options and a
 * confidence floor. Option ids are system-generated and immutable.
 */
export function SemifEditor({ nodeId, isOpen, onClose }: SemifEditorProps) {
  const data = useGraphStore(state => state.nodes.find(node => node.id === nodeId)?.data) as
    Record<string, unknown> | undefined;
  const updateNode = useGraphStore(state => state.updateNode);
  const removeOption = useGraphStore(state => state.removeVerificationOption);
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; label: string } | null>(null);

  const config = data as unknown as SemifConfig | undefined;
  const validation = useMemo(
    () => (config ? validateSemifConfig(config) : { valid: false, errors: ['No node'] }),
    [config]
  );

  if (!isOpen || !config?.question) return null;

  const options = config.question.options ?? [];

  const applyPatch = (patch: Partial<SemifConfig>) => {
    const nextConfig = { ...config, ...patch } as SemifConfig;
    updateNode(nodeId, {
      data: {
        ...patch,
        dynamicPorts: { outputs: deriveVerificationOptionPorts(nextConfig) },
      } as Partial<import('@graphiteweaver/shared').Node>,
    });
  };

  const updateQuestion = (questionPatch: Partial<SemifConfig['question']>) => {
    const nextQuestion = { ...config.question, ...questionPatch };
    const nextConfig = { ...config, question: nextQuestion } as SemifConfig;
    updateNode(nodeId, {
      data: {
        question: nextQuestion,
        dynamicPorts: { outputs: deriveVerificationOptionPorts(nextConfig) },
      } as Partial<import('@graphiteweaver/shared').Node>,
    });
  };

  const updateOptionLabel = (optionId: string, label: string) => {
    updateQuestion({
      options: options.map(option => (option.id === optionId ? { ...option, label } : option)),
    });
  };

  const addOption = () => {
    if (options.length >= 16) return;
    updateQuestion({
      options: [...options, createVerificationOption(`Option ${options.length + 1}`)],
    });
  };

  const confirmRemove = () => {
    if (!pendingRemoval) return;
    removeOption(nodeId, pendingRemoval.id);
    setPendingRemoval(null);
  };

  return (
    <SemifDialogPortal>
      <Modal isOpen={isOpen} onClose={onClose} title="Edit SemIf decision" size="lg">
        <div className="space-y-4" data-testid="semif-editor">
          <div>
            <label htmlFor="semif-prompt" className="block text-sm font-medium text-foreground">
              Question
            </label>
            <textarea
              id="semif-prompt"
              value={config.question.prompt}
              onChange={event => updateQuestion({ prompt: event.target.value })}
              rows={2}
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Routing only. The Decision has no correct option and no threshold.
            </p>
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
              {options.map((option, index) => (
                <li key={option.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={option.label}
                    onChange={event => updateOptionLabel(option.id, event.target.value)}
                    aria-label={`Option ${index + 1} label`}
                    className="flex-1 rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
                  />
                  <span className="truncate text-[10px] text-muted-foreground" title={option.id}>
                    {option.id}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (options.length <= 2) return;
                      setPendingRemoval({ id: option.id, label: option.label });
                    }}
                    disabled={options.length <= 2}
                    aria-label={`Remove ${option.label || `option ${index + 1}`}`}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          </div>

          <Input
            label="Min confidence (0 disables)"
            type="number"
            min={0}
            max={100}
            step={1}
            value={String(config.minConfidence)}
            onChange={event => applyPatch({ minConfidence: Number(event.target.value) })}
          />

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
    </SemifDialogPortal>
  );
}
