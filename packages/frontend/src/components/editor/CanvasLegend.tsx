import { NODE_REGISTRY } from '@graphiteweaver/shared';
import { FAMILY_STYLES, CONDITION_BADGES, familyStyle } from '../../utils/connection-style';

const NODE_STATUS_ITEMS = [
  { status: 'idle', label: 'Idle', icon: '○' },
  { status: 'queued', label: 'Queued', icon: '◐' },
  { status: 'running', label: 'Running', icon: '⟳' },
  { status: 'completed', label: 'Completed', icon: '✓' },
  { status: 'failed', label: 'Failed', icon: '✗' },
  { status: 'waiting_approval', label: 'Waiting Approval', icon: '⏸' },
  { status: 'retrying', label: 'Retrying', icon: '⟳' },
  { status: 'skipped', label: 'Skipped', icon: '○' },
] as const;

interface CanvasLegendProps {
  isOpen: boolean;
  onToggle: () => void;
}

export function CanvasLegend({ isOpen, onToggle }: CanvasLegendProps) {
  const NODE_LEGEND = Object.values(NODE_REGISTRY).map(definition => ({
    type: definition.type,
    label: definition.label,
    color: definition.color,
  }));

  return (
    <div className="absolute bottom-4 right-4 z-10">
      <button
        onClick={onToggle}
        className="flex items-center gap-2 rounded-lg bg-background border border-border px-3 py-2 text-sm font-medium shadow-lg hover:bg-muted/50 transition-colors"
        aria-expanded={isOpen}
        aria-controls="canvas-legend"
      >
        <span className="text-primary">≡</span>
        <span>Legend</span>
        <span className={`transition-transform ${isOpen ? 'rotate-180' : ''}`}>▼</span>
      </button>

      {isOpen && (
        <div
          id="canvas-legend"
          className="absolute bottom-full right-0 mb-2 w-80 rounded-lg bg-background border border-border shadow-xl p-4"
          role="region"
          aria-label="Graph canvas legend"
        >
          {/* Node Types */}
          <div className="mb-4">
            <h4 className="mb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Node Types
            </h4>
            <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-auto">
              {NODE_LEGEND.map(entry => (
                <div
                  key={entry.type}
                  className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted/50"
                  title={entry.label}
                >
                  <span className="w-3 h-3 rounded" style={{ backgroundColor: entry.color }} />
                  <span className="truncate">{entry.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Node Status */}
          <div className="mb-4">
            <h4 className="mb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Node Status
            </h4>
            <div className="space-y-1.5 max-h-40 overflow-auto">
              {NODE_STATUS_ITEMS.map(({ status, label, icon }) => (
                <div
                  key={status}
                  className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted/50"
                >
                  <span className="flex-shrink-0 w-5 text-center">{icon}</span>
                  <span className="truncate capitalize">{label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Connection families */}
          <div className="mb-4">
            <h4 className="mb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Connection Families
            </h4>
            <div className="space-y-2 max-h-40 overflow-auto">
              {Object.values(FAMILY_STYLES).map(family => {
                const style = familyStyle(family.family);
                return (
                  <div
                    key={family.family}
                    className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted/50"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 rounded-sm"
                        style={{ backgroundColor: `hsl(var(${style.colorToken}))` }}
                      />
                      {family.marker === 'filled-circle' && <span className="text-xs">●</span>}
                      {family.marker === 'filled-square' && <span className="text-xs">■</span>}
                      {family.marker === 'diamond' && <span className="text-xs">◆</span>}
                      {family.marker === 'stacked-bars' && <span className="text-xs">≡</span>}
                      {family.marker === 'hollow-ring' && <span className="text-xs">○</span>}
                    </div>
                    <span className="truncate">{style.label}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{style.line}</span>
                    <span className="ml-auto text-xs text-muted-foreground mr-2">{style.form}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Condition badges */}
          <div>
            <h4 className="mb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Decisions (Condition)
            </h4>
            <div className="space-y-1.5 max-h-40 overflow-auto">
              {CONDITION_BADGES.map(({ condition, glyph, label }) => (
                <div
                  key={condition}
                  className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted/50"
                >
                  <span className="flex-shrink-0 w-5 text-center">{glyph}</span>
                  <span className="truncate capitalize">{label}</span>
                  <span className="ml-auto text-xs text-muted-foreground">decision</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
