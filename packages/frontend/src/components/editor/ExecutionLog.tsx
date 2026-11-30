import { useState } from 'react';
import { Trash2, Download, Copy } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { useExecutionStore } from '../../stores/executionStore';

const LEVEL_COLORS = {
  debug: 'text-gray-500 dark:text-gray-400',
  info: 'text-blue-500 dark:text-blue-400',
  warn: 'text-yellow-500 dark:text-yellow-400',
  error: 'text-red-500 dark:text-red-400',
};

const LEVEL_ICONS = {
  debug: '◦',
  info: '●',
  warn: '▲',
  error: '■',
};

const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const ms = date.getMilliseconds().toString().padStart(3, '0');
  return (
    date.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }) +
    '.' +
    ms
  );
};

export function ExecutionLog() {
  const { logEntries, clearLogs } = useExecutionStore();
  const [filterLevel, setFilterLevel] = useState<'all' | 'debug' | 'info' | 'warn' | 'error'>(
    'all'
  );
  const [searchQuery, setSearchQuery] = useState('');

  const filteredLogs = logEntries.filter(entry => {
    if (filterLevel !== 'all' && entry.level !== filterLevel) return false;
    if (searchQuery && !entry.message.toLowerCase().includes(searchQuery.toLowerCase()))
      return false;
    return true;
  });

  return (
    <div className="flex flex-col h-full border-l border-border bg-card">
      <div className="flex items-center justify-between p-2 border-b border-border">
        <h3 className="font-medium text-sm">Execution Log</h3>
        <div className="flex items-center gap-1">
          <Select
            value={filterLevel}
            options={[
              { value: 'all', label: 'All' },
              { value: 'debug', label: 'Debug' },
              { value: 'info', label: 'Info' },
              { value: 'warn', label: 'Warn' },
              { value: 'error', label: 'Error' },
            ]}
            onChange={e =>
              setFilterLevel(e.target.value as 'all' | 'debug' | 'info' | 'warn' | 'error')
            }
            className="w-24"
          />
          <Button variant="ghost" size="sm" onClick={clearLogs} title="Clear logs">
            <Trash2 className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" title="Copy logs">
            <Copy className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" title="Download logs">
            <Download className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="p-2 border-b border-border">
        <Input
          placeholder="Search logs..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          className="text-xs"
        />
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {filteredLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-xs">
            {logEntries.length === 0 ? (
              <p>No log entries yet. Run a graph to see execution logs.</p>
            ) : (
              <p>No logs match the current filter.</p>
            )}
          </div>
        ) : (
          filteredLogs.map((entry, index) => (
            <div
              key={`${entry.timestamp}-${index}`}
              className={`
                flex items-start gap-2 text-xs font-mono px-2 py-1 rounded hover:bg-accent transition-colors
                ${LEVEL_COLORS[entry.level]}
              `}
            >
              <span className="text-muted-foreground shrink-0 w-8 text-right">
                {formatTime(entry.timestamp)}
              </span>
              <span className="shrink-0 w-4 text-center">{LEVEL_ICONS[entry.level]}</span>
              <span className="font-medium text-foreground shrink-0 w-20 truncate">
                {entry.nodeType}
              </span>
              <span className="flex-1 min-w-0 truncate">{entry.message}</span>
              {entry.metadata && Object.keys(entry.metadata).length > 0 && (
                <span className="text-muted-foreground shrink-0">
                  {JSON.stringify(entry.metadata)}
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
