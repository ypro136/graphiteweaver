import { BaseNode } from './BaseNode';
import { Code } from 'lucide-react';

const CoderNode = (props: {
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
        icon: <Code className="h-5 w-5" />,
        color: '#10B981',
      }}
    />
  );
};

export default CoderNode;
