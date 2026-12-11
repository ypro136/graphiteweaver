import { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle, XCircle, Loader2, RotateCcw, SkipForward, XOctagon } from 'lucide-react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import type { ApprovalDetails } from '@graphiteweaver/shared';

interface ApprovalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  nodeId?: string;
  operation?: string;
  details?: ApprovalDetails;
  timeoutMs?: number;
  timeoutAction?: 'approve' | 'deny' | 'escalate';
  // Spec-compliant fallback action (FR-009, FR-016)
  approvalFallback?: 'retry' | 'skip' | 'fail';
  // The editor passes its connected execution callbacks in so the dialog never
  // creates a second, never-connected daemon client (T725).
  onApprove: (
    nodeId: string,
    modifiedConfig?: Record<string, unknown>,
    modifiedInputValues?: Record<string, unknown>
  ) => Promise<void>;
  onDeny: (nodeId: string, reason: string) => Promise<void>;
  onModify: (
    nodeId: string,
    modifiedConfig: Record<string, unknown>,
    modifiedInputValues?: Record<string, unknown>
  ) => Promise<void>;
}

export function ApprovalDialog({
  isOpen,
  onClose,
  nodeId,
  operation = 'Unknown operation',
  details = { type: 'write', description: 'Unknown operation' } as ApprovalDetails,
  timeoutMs = 300000,
  timeoutAction = 'deny',
  approvalFallback = 'fail',
  onApprove,
  onDeny,
  onModify,
}: ApprovalDialogProps) {
  const [timeRemaining, setTimeRemaining] = useState(timeoutMs);
  const [isProcessing, setIsProcessing] = useState(false);
  const [modifiedConfig, setModifiedConfig] = useState<Record<string, unknown>>({});
  const [showModify, setShowModify] = useState(false);
  const [pendingKey, setPendingKey] = useState('');
  const [pendingValue, setPendingValue] = useState('');

  // Countdown timer
  useEffect(() => {
    if (!isOpen) return;

    const interval = setInterval(() => {
      setTimeRemaining(prev => {
        if (prev <= 1000) {
          handleTimeout();
          return 0;
        }
        return prev - 1000;
      });
    }, 1000);

    setTimeRemaining(timeoutMs);
    return () => clearInterval(interval);
  }, [isOpen, timeoutMs]);

  const handleTimeout = async () => {
    if (timeoutAction === 'approve') {
      await handleApprove();
    } else if (timeoutAction === 'escalate') {
      // Research R-009: escalate is handled as a deny, with a warning.
      console.warn(`[ApprovalDialog] timeout escalated to deny for ${nodeId}`);
      await handleDeny(`Timeout after ${timeoutMs}ms (escalated to deny)`);
    } else {
      await handleDeny(`Timeout after ${timeoutMs}ms`);
    }
  };

  const handleApprove = async () => {
    if (!nodeId) return;
    setIsProcessing(true);
    try {
      await onApprove(
        nodeId,
        showModify ? modifiedConfig : undefined,
        showModify ? modifiedConfig : undefined
      );
      onClose();
    } catch (error) {
      console.error('Failed to approve:', error);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeny = async (reason = 'Denied by user') => {
    if (!nodeId) return;
    setIsProcessing(true);
    try {
      await onDeny(nodeId, reason);
      onClose();
    } catch (error) {
      console.error('Failed to deny:', error);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleModify = async () => {
    if (!nodeId) return;
    setIsProcessing(true);
    try {
      await onModify(nodeId, modifiedConfig, modifiedConfig);
      onClose();
    } catch (error) {
      console.error('Failed to modify:', error);
    } finally {
      setIsProcessing(false);
    }
  };

  const formatTime = (ms: number) => {
    const seconds = Math.ceil(ms / 1000);
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title="Human in the Loop - Approval Required"
    >
      <div className="space-y-4">
        {/* Warning header */}
        <div className="flex items-start gap-3 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 rounded-lg">
          <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <h3 className="font-medium text-amber-900 dark:text-amber-100">Approval Required</h3>
            <p className="text-sm text-amber-800 dark:text-amber-200 mt-1">
              The graph execution is paused waiting for your approval to proceed with the following
              operation:
            </p>
          </div>
        </div>

        {/* Operation details */}
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Operation
            </label>
            <p className="font-mono text-sm bg-muted px-3 py-2 rounded">{operation}</p>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Node ID</label>
            <p className="font-mono text-sm bg-muted px-3 py-2 rounded">{nodeId || 'Unknown'}</p>
          </div>

          {Object.keys(details).length > 0 && (
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Details
              </label>
              <div className="bg-muted px-3 py-2 rounded max-h-40 overflow-auto">
                <pre className="text-xs font-mono whitespace-pre-wrap">
                  {JSON.stringify(details, null, 2)}
                </pre>
              </div>
            </div>
          )}

          {/* Timeout indicator */}
          <div className="flex items-center justify-between p-3 bg-muted rounded-lg">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span className="text-sm font-medium">Timeout in: {formatTime(timeRemaining)}</span>
            </div>
            <div className="flex items-center gap-2">
              {approvalFallback === 'retry' && <RotateCcw className="h-4 w-4 text-blue-500" />}
              {approvalFallback === 'skip' && <SkipForward className="h-4 w-4 text-amber-500" />}
              {approvalFallback === 'fail' && <XOctagon className="h-4 w-4 text-red-500" />}
              <span className="text-xs text-muted-foreground">
                Fallback: {approvalFallback}
              </span>
            </div>
          </div>
        </div>

        {/* Modify config section */}
        {showModify && (
          <div className="border-t pt-4">
            <h4 className="font-medium mb-3">Modify Configuration</h4>
            <div className="space-y-2 max-h-60 overflow-auto">
              {Object.entries(modifiedConfig).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Add configuration fields to override for this re-execution.
                </p>
              ) : (
                Object.entries(modifiedConfig).map(([key, value]) => (
                  <div key={key} className="flex gap-2">
                    <input
                      type="text"
                      value={key}
                      readOnly
                      className="flex-1 px-2 py-1 text-sm bg-muted border border-border rounded"
                    />
                    <input
                      type="text"
                      value={String(value)}
                      onChange={e => {
                        setModifiedConfig(prev => ({ ...prev, [key]: e.target.value }));
                      }}
                      className="flex-1 px-2 py-1 text-sm bg-background border border-border rounded"
                    />
                  </div>
                ))
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={pendingKey}
                  onChange={event => setPendingKey(event.target.value)}
                  placeholder="Config key"
                  aria-label="Modified config key"
                  className="flex-1 px-2 py-1 text-sm bg-background border border-border rounded"
                />
                <input
                  type="text"
                  value={pendingValue}
                  onChange={event => setPendingValue(event.target.value)}
                  placeholder="Value (JSON or text)"
                  aria-label="Modified config value"
                  className="flex-1 px-2 py-1 text-sm bg-background border border-border rounded"
                />
                <Button
                  variant="secondary"
                  onClick={() => {
                    const key = pendingKey.trim();
                    if (!key) return;
                    let value: unknown = pendingValue;
                    try {
                      value = JSON.parse(pendingValue);
                    } catch {
                      // Keep plain text when it is not valid JSON.
                    }
                    setModifiedConfig(prev => ({ ...prev, [key]: value }));
                    setPendingKey('');
                    setPendingValue('');
                  }}
                >
                  Add field
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-2 pt-4 border-t">
          <Button
            variant="ghost"
            onClick={() => setShowModify(!showModify)}
            disabled={isProcessing}
          >
            {showModify ? 'Hide Modify' : 'Modify Config'}
          </Button>
          {showModify && (
            <Button
              variant="secondary"
              onClick={handleModify}
              disabled={isProcessing}
              className="flex items-center gap-2"
            >
              <Loader2 className="h-4 w-4" />
              Modify & Re-execute
            </Button>
          )}
          <Button
            variant="danger"
            onClick={() => handleDeny('Denied by user')}
            disabled={isProcessing}
            className="flex items-center gap-2"
          >
            <XCircle className="h-4 w-4" />
            Deny
          </Button>
          <Button
            onClick={handleApprove}
            disabled={isProcessing}
            className="flex items-center gap-2"
          >
            <CheckCircle className="h-4 w-4" />
            Approve
          </Button>
        </div>
      </div>
    </Modal>
  );
}
