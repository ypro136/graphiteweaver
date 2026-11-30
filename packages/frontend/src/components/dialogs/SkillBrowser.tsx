import { useState, useEffect, useCallback } from 'react';
import { Search, ChevronDown, Loader2, FileText, BookOpen, ExternalLink } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { useDaemon } from '../../hooks/useDaemon';
import type { DiscoveredSkill } from '@graphiteweaver/shared';

interface SkillBrowserProps {
  isOpen: boolean;
  onClose: () => void;
  projectRoot?: string;
  onLoadSkill?: (skillName: string, loadFull: boolean) => Promise<void>;
}

const SKILL_SOURCES = [
  // Global paths (lower priority)
  {
    key: 'claude:global',
    source: 'claude',
    scope: 'global',
    label: 'Claude Skills (Global)',
    description: 'Global Claude Code skills',
    path: '~/.claude/skills',
  },
  {
    key: 'opencode:global',
    source: 'opencode',
    scope: 'global',
    label: 'OpenCode Skills (Global)',
    description: 'Global OpenCode skills',
    path: '~/.config/opencode/skills',
  },
  {
    key: 'harness:global',
    source: 'harness',
    scope: 'global',
    label: 'Harness Built-in (Global)',
    description: 'Global Harness skills',
    path: '~/.config/graphiteweaver/skills',
  },
  // Project paths (higher priority - override global)
  {
    key: 'claude:project',
    source: 'claude',
    scope: 'project',
    label: 'Claude Skills (Project)',
    description: 'Project Claude Code skills',
    path: '.claude/skills',
  },
  {
    key: 'opencode:project',
    source: 'opencode',
    scope: 'project',
    label: 'OpenCode Skills (Project)',
    description: 'Project OpenCode skills',
    path: '.opencode/skills',
  },
  {
    key: 'harness:project',
    source: 'harness',
    scope: 'project',
    label: 'Harness Skills (Project)',
    description: 'Project Harness skills',
    path: '.graphiteweaver/skills',
  },
  {
    key: 'config:project',
    source: 'config',
    scope: 'project',
    label: 'Config Skills (Project)',
    description: 'Project config skills',
    path: '.config/graphiteweaver/skills',
  },
];

interface SkillGroup {
  source: string;
  label: string;
  skills: DiscoveredSkill[];
  loading: boolean;
  error?: string;
  expanded: boolean;
}

export function SkillBrowser({ isOpen, onClose, projectRoot, onLoadSkill }: SkillBrowserProps) {
  const { discoverSkills, loadSkill } = useDaemon();
  const [searchQuery, setSearchQuery] = useState('');
  const [groups, setGroups] = useState<SkillGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedSkill, setSelectedSkill] = useState<DiscoveredSkill | null>(null);
  const [skillContent, setSkillContent] = useState<string>('');

  const loadAllSkills = useCallback(async () => {
    setLoading(true);
    try {
      const skills = await discoverSkills(projectRoot);

      // Group by source:scope
      const grouped: Record<string, DiscoveredSkill[]> = {};
      for (const skill of skills) {
        const key = `${skill.source}:${skill.scope}`;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(skill);
      }

      const newGroups: SkillGroup[] = SKILL_SOURCES.map(s => ({
        source: s.key,
        label: s.label,
        skills: grouped[s.key] || [],
        loading: false,
        expanded: false,
      }));

      setGroups(newGroups);
    } catch (error) {
      console.error('Failed to discover skills:', error);
    } finally {
      setLoading(false);
    }
  }, [discoverSkills, projectRoot]);

  useEffect(() => {
    if (isOpen) {
      loadAllSkills();
    }
  }, [isOpen, loadAllSkills]);

  const filteredGroups = groups
    .map(group => ({
      ...group,
      skills: group.skills.filter(skill => {
        const fm = skill.frontmatter as Record<string, unknown>;
        const description = (fm.description as string) || '';
        const tags = (fm.tags as string[]) || [];
        return (
          skill.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          description.toLowerCase().includes(searchQuery.toLowerCase()) ||
          tags.some(t => t.toLowerCase().includes(searchQuery.toLowerCase()))
        );
      }),
    }))
    .filter(group => group.skills.length > 0);

  const handleLoadSkill = async (skill: DiscoveredSkill, loadFull: boolean) => {
    setSelectedSkill(skill);
    setSkillContent('');

    try {
      const loaded = await loadSkill(skill.name, projectRoot, loadFull);
      if (loaded?.content) {
        setSkillContent(loaded.content);
      }

      if (onLoadSkill) {
        await onLoadSkill(skill.name, loadFull);
      }
    } catch (error) {
      console.error('Failed to load skill:', error);
      setSkillContent(`Error loading skill: ${error}`);
    }
  };

  const handleViewFull = async (skill: DiscoveredSkill) => {
    await handleLoadSkill(skill, true);
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" title="Skill Browser">
      <div className="flex h-[70vh] flex-col">
        {/* Search Bar */}
        <div className="flex gap-2 p-4 border-b">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search skills by name, description, or tags..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
          <Button variant="ghost" onClick={loadAllSkills} disabled={loading}>
            <Loader2 className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex overflow-hidden">
          {/* Skill List */}
          <div className="w-96 border-r flex flex-col">
            {loading ? (
              <div className="flex-1 flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : filteredGroups.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-muted-foreground">
                <p className="text-center">No skills found</p>
              </div>
            ) : (
              <div className="flex-1 overflow-auto">
                {filteredGroups.map(group => (
                  <div key={group.source} className="border-b">
                    <button
                      onClick={() =>
                        setGroups(prev =>
                          prev.map(g =>
                            g.source === group.source ? { ...g, expanded: !g.expanded } : g
                          )
                        )
                      }
                      className="w-full px-4 py-3 flex items-center justify-between bg-muted/50 hover:bg-muted transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <BookOpen className="h-5 w-5 text-primary" />
                        <span className="font-medium">{group.label}</span>
                        <span className="text-xs text-muted-foreground bg-background px-2 py-0.5 rounded">
                          {group.skills.length}
                        </span>
                      </div>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${group.expanded ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {group.expanded && (
                      <div className="p-2 space-y-1">
                        {group.skills.map(skill => {
                          const fm = skill.frontmatter as Record<string, unknown>;
                          const description = (fm.description as string) || '';
                          const tags = (fm.tags as string[]) || [];
                          return (
                            <button
                              key={skill.name}
                              onClick={() => setSelectedSkill(skill)}
                              className={`w-full px-3 py-2 text-left rounded-lg transition-colors ${
                                selectedSkill?.name === skill.name
                                  ? 'bg-primary text-primary-foreground'
                                  : 'hover:bg-muted'
                              }`}
                            >
                              <div className="font-medium text-sm">{skill.name}</div>
                              <div className="text-xs text-muted-foreground truncate">
                                {description}
                              </div>
                              {tags.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {tags.slice(0, 3).map(tag => (
                                    <span
                                      key={tag}
                                      className="text-xs px-1.5 py-0.5 bg-muted rounded"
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
                ))}
              </div>
            )}
          </div>

          {/* Skill Detail */}
          <div className="flex-1 flex flex-col min-w-0">
            {selectedSkill ? (
              <div className="flex-1 flex flex-col">
                {/* Skill Header */}
                <div className="p-4 border-b bg-muted/30">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <BookOpen className="h-5 w-5 text-primary" />
                        <h3 className="font-semibold truncate">{selectedSkill.name}</h3>
                        <span className="text-xs px-2 py-0.5 bg-primary/10 text-primary rounded">
                          {selectedSkill.source}
                        </span>
                        {!!(selectedSkill.frontmatter as Record<string, unknown>)?.autoInvoke && (
                          <span className="text-xs px-2 py-0.5 bg-green-100 text-green-700 rounded">
                            Auto-invoke
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">
                        {((selectedSkill.frontmatter as Record<string, unknown>)
                          ?.description as string) || ''}
                      </p>
                      <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                        <span>
                          Version:{' '}
                          {((selectedSkill.frontmatter as Record<string, unknown>)
                            ?.version as string) || '1.0.0'}
                        </span>
                        {!!((selectedSkill.frontmatter as Record<string, unknown>)
                          ?.author as string) && (
                          <span>
                            By:{' '}
                            {
                              (selectedSkill.frontmatter as Record<string, unknown>)
                                ?.author as string
                            }
                          </span>
                        )}
                      </div>
                      {(
                        ((selectedSkill.frontmatter as Record<string, unknown>)
                          ?.tags as string[]) || []
                      ).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2">
                          {(
                            ((selectedSkill.frontmatter as Record<string, unknown>)
                              ?.tags as string[]) || []
                          ).map(tag => (
                            <span key={tag} className="text-xs px-2 py-0.5 bg-muted rounded">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleViewFull(selectedSkill!)}
                      >
                        <FileText className="h-4 w-4 mr-1" />
                        View Full
                      </Button>
                      <Button size="sm" onClick={() => handleLoadSkill(selectedSkill!, true)}>
                        <ExternalLink className="h-4 w-4 mr-1" />
                        Load Skill
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Skill Content */}
                <div className="flex-1 overflow-auto p-4">
                  {skillContent ? (
                    <pre className="text-sm font-mono whitespace-pre-wrap text-foreground">
                      {skillContent}
                    </pre>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-muted-foreground">
                      <p>Click "View Full" to load the complete skill content</p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-muted-foreground">
                <div className="text-center">
                  <BookOpen className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p className="text-lg">Select a skill to view details</p>
                  <p className="text-sm mt-1">Search or browse skills from the left panel</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
