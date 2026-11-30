import { BaseNode } from './BaseNode';
import { ListTodo } from 'lucide-react';

const PlannerNode = (props: {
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
        icon: <ListTodo className="h-5 w-5" />,
        color: '#3B82F6',
      }}
    />
  );
};

export default PlannerNode;
