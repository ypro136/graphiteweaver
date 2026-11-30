import { BaseNode } from './BaseNode';
import { Users } from 'lucide-react';

const SubagentSpawnerNode = (props: {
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
        icon: <Users className="h-5 w-5" />,
        color: '#6366F1',
      }}
    />
  );
};

export default SubagentSpawnerNode;
