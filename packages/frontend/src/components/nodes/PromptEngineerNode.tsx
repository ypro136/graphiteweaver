import { BaseNode } from './BaseNode';
import { MessageSquare } from 'lucide-react';

const PromptEngineerNode = (props: {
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
        icon: <MessageSquare className="h-5 w-5" />,
        color: '#8B5CF6',
      }}
    />
  );
};

export default PromptEngineerNode;
