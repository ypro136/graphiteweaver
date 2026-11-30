import { BaseNode } from './BaseNode';
import { BookOpen } from 'lucide-react';

const SkillLoaderNode = (props: {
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
        icon: <BookOpen className="h-5 w-5" />,
        color: '#8B5CF6',
      }}
    />
  );
};

export default SkillLoaderNode;
