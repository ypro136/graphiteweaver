import { BaseNode } from './BaseNode';
import { FileText } from 'lucide-react';

const FileGetterNode = (props: {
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
        icon: <FileText className="h-5 w-5" />,
        color: '#6366F1',
      }}
    />
  );
};

export default FileGetterNode;
