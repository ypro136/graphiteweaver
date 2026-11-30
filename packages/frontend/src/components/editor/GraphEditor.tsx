import '@xyflow/react/dist/style.css';
import { GraphCanvas } from './GraphCanvas';
import { useGraphStore } from '../../stores/graphStore';

export function GraphEditor() {
  const { onNodesChange, onEdgesChange, onConnect } = useGraphStore();

  return (
    <div className="flex-1 relative w-full h-full">
      <GraphCanvas
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
      />
    </div>
  );
}
