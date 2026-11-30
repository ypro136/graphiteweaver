import { clsx } from 'clsx';
import { Menu, Play, Square, Pause, RotateCcw, StepForward, Settings } from 'lucide-react';
import { Button } from '../ui/Button';
import { Toolbar, ToolbarGroup, ToolbarSeparator } from '../ui/Toolbar';
import { ThemeToggle } from './ThemeToggle';

interface HeaderProps {
  projectName?: string;
  graphName?: string;
  onRunClick?: () => void;
  onPauseClick?: () => void;
  onStopClick?: () => void;
  onStepClick?: () => void;
  onRestartClick?: () => void;
  onSettingsClick?: () => void;
  isRunning?: boolean;
  isConnected?: boolean;
  runPrompt?: string;
  onRunPromptChange?: (value: string) => void;
}

export function Header({
  projectName = 'No Project',
  graphName = 'No Graph',
  onRunClick,
  onPauseClick,
  onStopClick,
  onStepClick,
  onRestartClick,
  onSettingsClick,
  isRunning = false,
  isConnected = false,
  runPrompt = '',
  onRunPromptChange,
}: HeaderProps) {
  return (
    <header className="h-14 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-40">
      <Toolbar className="h-full">
        <ToolbarGroup>
          <Button variant="ghost" size="sm" className="text-foreground">
            <Menu className="h-4 w-4" />
          </Button>
        </ToolbarGroup>
        <ToolbarSeparator />
        <ToolbarGroup>
          <div className="flex items-center gap-2 px-2">
            <span className="text-sm font-medium truncate max-w-[150px]">{projectName}</span>
            <span className="text-muted-foreground text-xs">/</span>
            <span className="text-sm font-medium truncate max-w-[150px]">{graphName}</span>
          </div>
        </ToolbarGroup>
        <ToolbarSeparator />
        <ToolbarGroup>
          <Button variant="ghost" size="sm" onClick={onRestartClick} title="Restart">
            <RotateCcw className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onStepClick} title="Step">
            <StepForward className="h-4 w-4" />
          </Button>
        </ToolbarGroup>
        <ToolbarSeparator />
        <ToolbarGroup>
          {!isRunning ? (
            <>
              <input
                type="text"
                value={runPrompt}
                onChange={event => onRunPromptChange?.(event.target.value)}
                placeholder="Task prompt"
                aria-label="Task prompt"
                className="h-8 w-56 rounded border border-border bg-background px-2 text-sm"
              />
              <Button variant="primary" size="sm" onClick={onRunClick} className="gap-1">
                <Play className="h-4 w-4" />
                Run
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" size="sm" onClick={onPauseClick} className="gap-1">
                <Pause className="h-4 w-4" />
                Pause
              </Button>
              <Button variant="danger" size="sm" onClick={onStopClick} className="gap-1">
                <Square className="h-4 w-4" />
                Stop
              </Button>
            </>
          )}
        </ToolbarGroup>
        <ToolbarGroup className="ml-auto">
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={onSettingsClick} title="Graph Settings">
            <Settings className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-2">
            <span
              className={clsx('h-2 w-2 rounded-full', isConnected ? 'bg-green-500' : 'bg-red-500')}
            />
            <span className="text-xs text-muted-foreground">
              {isConnected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
        </ToolbarGroup>
      </Toolbar>
    </header>
  );
}
