import { BaseNode } from './BaseNode';
import { ClipboardList } from 'lucide-react';

const TaskPlannerNode = (props: {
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
        icon: <ClipboardList className="h-5 w-5" />,
        color: '#F97316',
      }}
    />
  );
};

export default TaskPlannerNode;
