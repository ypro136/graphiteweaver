import { BaseNode } from './BaseNode';
import { Type } from 'lucide-react';

/** FR-054: one editable text value, one string output, no inputs. */
const TextInputNode = (props: {
  id: string;
  type: string;
  position?: { x: number; y: number };
  data: Record<string, unknown>;
  selected?: boolean;
}) => {
  return (
    <BaseNode
      {...props}
      data={{
        ...props.data,
        icon: <Type className="h-5 w-5" />,
        color: '#0EA5E9',
      }}
    />
  );
};

export default TextInputNode;
