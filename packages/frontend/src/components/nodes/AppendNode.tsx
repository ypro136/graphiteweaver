import { BaseNode } from './BaseNode';
import { Plus } from 'lucide-react';

/** FR-055/FR-056: first + separator + second; total node, no failure output. */
const AppendNode = (props: {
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
        icon: <Plus className="h-5 w-5" />,
        color: '#0EA5E9',
      }}
    />
  );
};

export default AppendNode;
