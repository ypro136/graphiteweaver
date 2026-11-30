import { useState } from 'react';
import { BaseNode } from './BaseNode';
import { GitFork } from 'lucide-react';
import { deriveVerificationOptionPorts } from '@graphiteweaver/shared';
import type { SemifConfig } from '@graphiteweaver/shared';
import { SemifEditor } from '../dialogs/SemifEditor';

/**
 * FR-086/FR-090/FR-167: one SemIf Decision renders one output handle per
 * configured option plus `confidence`, `error`, and `always`; it has no
 * correctness success/failure. The authoring editor opens from the node body.
 */
const SemifNode = (props: {
  id: string;
  type: string;
  position?: { x: number; y: number };
  data: Record<string, unknown>;
  selected?: boolean;
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const config = props.data as unknown as SemifConfig;
  const dynamicPorts = { outputs: deriveVerificationOptionPorts(config) };

  return (
    <>
      <BaseNode
        {...props}
        data={{
          ...props.data,
          icon: <GitFork className="h-5 w-5" />,
          color: '#A855F7',
          dynamicPorts,
        }}
        footer={
          <button
            type="button"
            className="nodrag nopan w-full rounded border border-border px-2 py-1 text-[10px] text-foreground hover:bg-accent"
            onClick={event => {
              event.stopPropagation();
              setEditorOpen(true);
            }}
            aria-label="Edit SemIf decision question"
          >
            Edit decision
          </button>
        }
      />
      <SemifEditor nodeId={props.id} isOpen={editorOpen} onClose={() => setEditorOpen(false)} />
    </>
  );
};

export default SemifNode;
