import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, Loader2, RefreshCw, Search } from 'lucide-react';
import type { DiscoveredSkill, LoadedSkill } from '@graphiteweaver/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { useDaemon } from '../hooks/useDaemon';
import { useProjectStore } from '../stores/projectStore';
import { useToastStore } from '../stores/toastStore';

const SCOPE_LABELS: Record<string, string> = {
  builtin: 'Built-in Skills',
  global: 'GraphiteWeaver Global',
  project: 'GraphiteWeaver Project',
  'claude-global': 'Claude Global',
  'claude-project': 'Claude Project',
  'opencode-global': 'OpenCode Global',
  'opencode-project': 'OpenCode Project',
};

const SCOPE_ORDER = ['builtin', 'project', 'global', 'claude-project', 'claude-global', 'opencode-project', 'opencode-global'];

function frontmatterString(skill: DiscoveredSkill, key: string): string | undefined {
  const value = skill.frontmatter[key];
  return typeof value === 'string' ? value : undefined;
}

function frontmatterTags(skill: DiscoveredSkill): string[] {
  const value = skill.frontmatter.tags;
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : [];
}

function scopeLabel(scope: string): string {
  return SCOPE_LABELS[scope] ?? scope;
}

interface SkillGroup {
  scope: string;
  label: string;
  skills: DiscoveredSkill[];
}

/**
 * Skill browser page (FR-014, FR-015, SC-014).
 *
 * Discovery only returns frontmatter, so the list renders from metadata. The
 * full markdown body is requested on demand when a skill is selected.
 */
export function SkillsPage() {
  const { isConnected, discoverSkills, loadSkill } = useDaemon();
  const projectRoot = useProjectStore(state => state.currentProject?.path);
  const addToast = useToastStore(state => state.addToast);
  const [skills, setSkills] = useState<DiscoveredSkill[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<DiscoveredSkill | null>(null);
  const [loaded, setLoaded] = useState<LoadedSkill | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const discovered = await discoverSkills(projectRoot);
      setSkills(discovered);
      setExpandedSources(prev => {
        const next: Record<string, boolean> = { ...prev };
        for (const scope of SCOPE_ORDER) {
          if (next[scope] === undefined) next[scope] = true;
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to discover skills');
    } finally {
      setLoading(false);
    }
  }, [discoverSkills, projectRoot]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const groups = useMemo<SkillGroup[]>(() => {
    const needle = query.trim().toLowerCase();
    const filtered = skills.filter(skill => {
      if (!needle) return true;
      const description = frontmatterString(skill, 'description') ?? '';
      const tags = frontmatterTags(skill);
      return (
        skill.name.toLowerCase().includes(needle) ||
        description.toLowerCase().includes(needle) ||
        tags.some(tag => tag.toLowerCase().includes(needle))
      );
    });

    const byScope = new Map<string, DiscoveredSkill[]>();
    for (const skill of filtered) {
      const bucket = byScope.get(skill.scope) ?? [];
      bucket.push(skill);
      byScope.set(skill.scope, bucket);
    }

    const orderedScopes = [
      ...SCOPE_ORDER.filter(scope => byScope.has(scope)),
      ...[...byScope.keys()].filter(scope => !SCOPE_ORDER.includes(scope)).sort(),
    ];

    return orderedScopes.map(scope => ({
      scope,
      label: scopeLabel(scope),
      skills: (byScope.get(scope) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }, [skills, query]);

  const selectSkill = async (skill: DiscoveredSkill) => {
    setSelected(skill);
    setLoaded(null);
    setDetailLoading(true);
    try {
      const result = await loadSkill(skill.name, projectRoot, true);
      if (!result) {
        throw new Error(`Skill not found: ${skill.name}`);
      }
      setLoaded(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load skill';
      addToast({ message, type: 'error' });
    } finally {
      setDetailLoading(false);
    }
  };

  const toggleScope = (scope: string) => {
    setExpandedSources(prev => ({ ...prev, [scope]: !prev[scope] }));
  };

  const totalSkills = skills.length;

  return (
    <div className="p-6">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h1 className="text-3xl font-bold">Skills</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {totalSkills} skill{totalSkills === 1 ? '' : 's'} discovered
            {projectRoot ? (
              <>
                {' '}
                for <span className="font-mono">{projectRoot}</span>
              </>
            ) : (
              ' (no project selected, searching global paths)'
            )}
            {!isConnected && ' (daemon disconnected)'}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Frontmatter is loaded during discovery; the full skill body is loaded on demand.
          </p>
        </div>
        <Button variant="secondary" onClick={() => void refresh()} loading={loading}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          className="pl-10"
          placeholder="Search by name, description, or tag..."
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex gap-4 min-h-[60vh]">
        <div className="w-80 shrink-0 rounded-lg border border-border overflow-hidden">
          {loading && skills.length === 0 ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : groups.length === 0 ? (
            <div className="px-4 py-16 text-center text-sm text-muted-foreground">
              No skills found. Add a skill under <span className="font-mono">.graphiteweaver/skills</span>{' '}
              or a global skill path.
            </div>
          ) : (
            <div className="max-h-[70vh] overflow-auto">
              {groups.map(group => {
                const expanded = expandedSources[group.scope] ?? true;
                return (
                  <div key={group.scope} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleScope(group.scope)}
                      className="flex w-full items-center justify-between bg-muted/50 px-3 py-2 text-left hover:bg-muted"
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <BookOpen className="h-4 w-4 text-primary" />
                        {group.label}
                        <span className="rounded bg-background px-1.5 py-0.5 text-xs text-muted-foreground">
                          {group.skills.length}
                        </span>
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {expanded && (
                      <div className="p-2 space-y-1">
                        {group.skills.map(skill => {
                          const description = frontmatterString(skill, 'description') ?? '';
                          const tags = frontmatterTags(skill);
                          const isSelected = selected?.name === skill.name;
                          return (
                            <button
                              key={`${skill.scope}:${skill.path}`}
                              type="button"
                              onClick={() => void selectSkill(skill)}
                              className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                                isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                              }`}
                            >
                              <div className="text-sm font-medium">{skill.name}</div>
                              {description && (
                                <div
                                  className={`text-xs truncate ${
                                    isSelected
                                      ? 'text-primary-foreground/80'
                                      : 'text-muted-foreground'
                                  }`}
                                >
                                  {description}
                                </div>
                              )}
                              {tags.length > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {tags.slice(0, 3).map(tag => (
                                    <span
                                      key={tag}
                                      className={`rounded px-1.5 py-0.5 text-xs ${
                                        isSelected ? 'bg-primary-foreground/20' : 'bg-muted'
                                      }`}
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 rounded-lg border border-border">
          {!selected ? (
            <div className="flex h-full min-h-[40vh] flex-col items-center justify-center text-center text-muted-foreground">
              <BookOpen className="mb-4 h-12 w-12 opacity-40" />
              <p className="text-lg">Select a skill</p>
              <p className="text-sm mt-1">
                Metadata is shown immediately; content loads on demand.
              </p>
            </div>
          ) : (
            <div className="flex h-full flex-col">
              <div className="border-b border-border bg-muted/30 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{selected.name}</h2>
                  <span className="rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">
                    {scopeLabel(selected.scope)}
                  </span>
                  {frontmatterString(selected, 'version') && (
                    <span className="text-xs text-muted-foreground">
                      v{frontmatterString(selected, 'version')}
                    </span>
                  )}
                  {frontmatterString(selected, 'author') && (
                    <span className="text-xs text-muted-foreground">
                      by {frontmatterString(selected, 'author')}
                    </span>
                  )}
                </div>
                {frontmatterString(selected, 'description') && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {frontmatterString(selected, 'description')}
                  </p>
                )}
                <p className="mt-2 truncate font-mono text-xs text-muted-foreground">
                  {selected.path}
                </p>
                {frontmatterTags(selected).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {frontmatterTags(selected).map(tag => (
                      <span key={tag} className="rounded bg-muted px-2 py-0.5 text-xs">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-auto p-4">
                {detailLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  </div>
                ) : loaded?.content ? (
                  <pre className="whitespace-pre-wrap font-mono text-sm text-foreground">
                    {loaded.content}
                  </pre>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No body content was found for this skill.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
