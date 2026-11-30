import { create } from 'zustand';

export interface HoveredPort {
  nodeId: string;
  portId: string;
  direction: 'input' | 'output';
}

export interface ConnectionTooltipState {
  hoveredEdgeId: string | null;
  hoveredPort: HoveredPort | null;
  anchor: { x: number; y: number } | null;
  visible: boolean;
  showEdgeTooltip: (edgeId: string, anchor: { x: number; y: number }) => void;
  showPortTooltip: (port: HoveredPort, anchor: { x: number; y: number }) => void;
  hideTooltip: () => void;
}

export const useConnectionTooltipStore = create<ConnectionTooltipState>(set => ({
  hoveredEdgeId: null,
  hoveredPort: null,
  anchor: null,
  visible: false,

  showEdgeTooltip: (edgeId, anchor) =>
    set({ hoveredEdgeId: edgeId, hoveredPort: null, anchor, visible: true }),

  showPortTooltip: (port, anchor) =>
    set({ hoveredEdgeId: null, hoveredPort: port, anchor, visible: true }),

  hideTooltip: () => set({ visible: false, hoveredEdgeId: null, hoveredPort: null, anchor: null }),
}));
