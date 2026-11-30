import { Sun, Moon, Monitor } from 'lucide-react';
import { Button } from '../ui/Button';
import { useThemeStore } from '../../stores/themeStore';
import type { ThemeMode } from '../../utils/theme';

const MODES: Array<{
  value: ThemeMode;
  label: string;
  title: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'light', label: 'Light', title: 'Light theme', Icon: Sun },
  { value: 'dark', label: 'Dark', title: 'Dark theme', Icon: Moon },
  { value: 'system', label: 'Follow System', title: 'Follow system theme', Icon: Monitor },
];

export function ThemeToggle() {
  const { mode, setMode } = useThemeStore();

  return (
    <div
      role="group"
      aria-label="Theme"
      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-1"
    >
      {MODES.map(m => (
        <Button
          key={m.value}
          variant="ghost"
          size="sm"
          onClick={() => setMode(m.value)}
          aria-pressed={mode === m.value}
          aria-label={m.title}
          className={
            mode === m.value ? 'bg-accent text-accent-foreground shadow-sm' : 'hover:bg-accent/50'
          }
        >
          <m.Icon className="h-4 w-4" />
          <span className="sr-only">{m.label}</span>
        </Button>
      ))}
    </div>
  );
}
