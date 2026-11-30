import { BaseNode } from './BaseNode';
import { Brain } from 'lucide-react';

const ReasonerNode = (props: {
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
        icon: <Brain className="h-5 w-5" />,
        color: '#06B6D4',
      }}
    />
  );
};

export default ReasonerNode;
