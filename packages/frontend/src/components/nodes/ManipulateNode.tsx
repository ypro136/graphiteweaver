import { BaseNode } from './BaseNode';
import { Edit } from 'lucide-react';

const ManipulateNode = (props: {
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
        icon: <Edit className="h-5 w-5" />,
        color: '#EF4444',
      }}
    />
  );
};

export default ManipulateNode;
