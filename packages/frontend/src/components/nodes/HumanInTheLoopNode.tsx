import { BaseNode } from './BaseNode';
import { ShieldAlert } from 'lucide-react';

const HumanInTheLoopNode = (props: {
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
        icon: <ShieldAlert className="h-5 w-5" />,
        color: '#F59E0B',
      }}
    />
  );
};

export default HumanInTheLoopNode;
