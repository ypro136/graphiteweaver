import { BaseNode } from './BaseNode';
import { Split } from 'lucide-react';

/** FR-058: array input, item/index outputs, and the explicit condition trio. */
const FanoutNode = (props: {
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
        icon: <Split className="h-5 w-5" />,
        color: '#8B5CF6',
      }}
    />
  );
};

export default FanoutNode;
