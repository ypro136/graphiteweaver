import { BaseNode } from './BaseNode';
import { Database } from 'lucide-react';

const MemoryManagerNode = (props: {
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
        icon: <Database className="h-5 w-5" />,
        color: '#06B6D4',
      }}
    />
  );
};

export default MemoryManagerNode;
