import { useState, useEffect, useCallback } from 'react';
import { X, Plus, FolderOpen, Loader2, Check, Trash2, Search } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { useDaemon } from '../../hooks/useDaemon';
import type { ProjectInfo } from '@graphiteweaver/shared';

interface ProjectPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect?: (project: ProjectInfo) => void;
  onCreate?: (name: string, path: string) => Promise<void>;
}

interface ProjectForm {
  name: string;
  path: string;
}

export function ProjectPicker({ isOpen, onClose, onSelect, onCreate }: ProjectPickerProps) {
  const { listProjects, createProject, deleteProject } = useDaemon();
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [form, setForm] = useState<ProjectForm>({ name: '', path: '' });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const projectList = await listProjects();
      setProjects(projectList);
    } catch (error) {
      console.error('Failed to load projects:', error);
    } finally {
      setLoading(false);
    }
  }, [listProjects]);

  useEffect(() => {
    if (isOpen) {
      loadProjects();
    }
  }, [isOpen, loadProjects]);

  const filteredProjects = projects.filter(
    p =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.path.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSelect = (project: ProjectInfo) => {
    if (onSelect) {
      onSelect(project);
    }
    onClose();
  };

  const handleCreate = async () => {
    setFormErrors({});

    if (!form.name.trim()) {
      setFormErrors({ name: 'Project name is required' });
      return;
    }
    if (!form.path.trim()) {
      setFormErrors({ path: 'Project path is required' });
      return;
    }

    setCreating(true);
    try {
      if (onCreate) {
        await onCreate(form.name, form.path);
      } else {
        await createProject(form.name, form.path);
      }
      setForm({ name: '', path: '' });
      setShowCreateForm(false);
      await loadProjects();
    } catch (error) {
      setFormErrors({ form: error instanceof Error ? error.message : 'Failed to create project' });
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (project: ProjectInfo) => {
    if (!confirm(`Delete project "${project.name}"? This cannot be undone.`)) return;

    try {
      await deleteProject(project.path);
      await loadProjects();
    } catch (error) {
      console.error('Failed to delete project:', error);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" title="Project Picker">
      <div className="flex flex-col h-[70vh]">
        {/* Header with Search and Create */}
        <div className="flex gap-2 p-4 border-b">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search projects..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
          <Button
            variant={showCreateForm ? 'secondary' : 'ghost'}
            onClick={() => setShowCreateForm(!showCreateForm)}
          >
            <Plus className="h-4 w-4 mr-1" />
            {showCreateForm ? 'Cancel' : 'New Project'}
          </Button>
        </div>

        {/* Create Project Form */}
        {showCreateForm && (
          <div className="p-4 border-b bg-muted/30 space-y-4">
            <h3 className="font-semibold">Create New Project</h3>

            <div>
              <label className="block text-sm font-medium mb-1">
                Project Name <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                placeholder="my-project"
                error={formErrors.name}
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Project Path <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                value={form.path}
                onChange={e => setForm({ ...form, path: e.target.value })}
                placeholder="~/projects/my-project"
                error={formErrors.path}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Supports ~, &#123;project&#125;, &#123;config_dir&#125;, and &#36;&#123;VAR&#125;
                expansion
              </p>
            </div>

            {formErrors.form && (
              <div className="flex items-center gap-1 text-red-500 dark:text-red-400 text-sm">
                <X className="h-4 w-4" />
                <span>{formErrors.form}</span>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowCreateForm(false)} disabled={creating}>
                Cancel
              </Button>
              <Button onClick={handleCreate} disabled={creating}>
                <Loader2 className={`h-4 w-4 ${creating ? 'animate-spin' : ''}`} />
                {creating ? 'Creating...' : 'Create Project'}
              </Button>
            </div>
          </div>
        )}

        {/* Project List */}
        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="flex items-center justify-center h-64">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
              <FolderOpen className="h-12 w-12 mb-4 opacity-50" />
              <p className="text-lg">No projects found</p>
              <p className="text-sm mt-1">
                {searchQuery ? 'Try adjusting your search' : 'Create a new project to get started'}
              </p>
            </div>
          ) : (
            <div className="divide-y">
              {filteredProjects.map(project => (
                <div
                  key={project.name}
                  className="p-4 hover:bg-muted/50 transition-colors flex items-center justify-between"
                  onClick={() => handleSelect(project)}
                >
                  <div className="flex items-center gap-4 flex-1 min-w-0">
                    <div className="p-2 bg-primary/10 rounded-lg">
                      <FolderOpen className="h-6 w-6 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="font-medium truncate">{project.name}</h4>
                        {project.hasGraph && (
                          <span className="text-xs px-2 py-0.5 bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-300 rounded">
                            Has Graph
                          </span>
                        )}
                        {project.hasConfig && (
                          <span className="text-xs px-2 py-0.5 bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 rounded">
                            Has Config
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground truncate">{project.path}</p>
                      <p className="text-xs text-muted-foreground">
                        Last opened: {new Date(project.lastOpened).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={e => {
                        e.stopPropagation();
                        handleSelect(project);
                      }}
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={e => {
                        e.stopPropagation();
                        handleDelete(project);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-red-500 dark:text-red-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
