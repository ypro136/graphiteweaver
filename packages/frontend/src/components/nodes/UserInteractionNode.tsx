import { BaseNode } from './BaseNode';
import { User } from 'lucide-react';

const UserInteractionNode = (props: {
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
        icon: <User className="h-5 w-5" />,
        color: '#EC4899',
      }}
    />
  );
};

export default UserInteractionNode;
