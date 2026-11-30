import { useState } from 'react';
import { BaseNode } from './BaseNode';
import { CheckCircle } from 'lucide-react';
import { deriveVerificationOptionPorts } from '@graphiteweaver/shared';
import type { VerificationConfig } from '@graphiteweaver/shared';
import { VerificationEditor } from '../dialogs/VerificationEditor';

/**
 * FR-065/FR-066/FR-121: one Verification node renders one question, one output
 * handle per configured answer option, and the reserved trio/confidence/error
 * handles. The authoring editor opens from the node body.
 */
const VerificationNode = (props: {
  id: string;
  type: string;
  position?: { x: number; y: number };
  data: Record<string, unknown>;
  selected?: boolean;
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const config = props.data as unknown as VerificationConfig;
  const dynamicPorts = { outputs: deriveVerificationOptionPorts(config) };

  return (
    <>
      <BaseNode
        {...props}
        data={{
          ...props.data,
          icon: <CheckCircle className="h-5 w-5" />,
          color: '#F59E0B',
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
            aria-label="Edit verification question"
          >
            Edit question
          </button>
        }
      />
      <VerificationEditor
        nodeId={props.id}
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
      />
    </>
  );
};

export default VerificationNode;
