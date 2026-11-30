import { BaseNode } from './BaseNode';
import { Terminal } from 'lucide-react';

const BuildRunNode = (props: {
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
        icon: <Terminal className="h-5 w-5" />,
        color: '#84CC16',
      }}
    />
  );
};

export default BuildRunNode;
