import { create } from 'zustand';
import type { ProjectInfo } from '@graphiteweaver/shared';

interface ProjectState {
  currentProject: ProjectInfo | null;
  projectsList: ProjectInfo[];
  graphId: string | null;
  setCurrentProject: (project: ProjectInfo | null) => void;
  setProjectsList: (projects: ProjectInfo[]) => void;
  setGraphId: (graphId: string | null) => void;
}

/** Hydrate the active project from the desktop shell's environment. */
export function hydrateProjectFromEnv(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
  argv: string[] = typeof process !== 'undefined' ? process.argv : []
): void {
  const arg = argv.find(value => value.startsWith('--graphiteweaver-project-root='));
  const root = env.GRAPHITEWEAVER_PROJECT_ROOT || arg?.slice('--graphiteweaver-project-root='.length);
  if (!root) return;
  const name = root.split(/[\\/]/).filter(Boolean).pop() || 'project';
  useProjectStore.getState().setCurrentProject({
    name,
    path: root,
    lastOpened: Date.now(),
    hasGraph: true,
    hasConfig: true,
  });
}

export const useProjectStore = create<ProjectState>(set => ({
  currentProject: null,
  projectsList: [],
  graphId: null,
  setCurrentProject: (project: ProjectInfo | null) => set({ currentProject: project }),
  setProjectsList: (projects: ProjectInfo[]) => set({ projectsList: projects }),
  setGraphId: (graphId: string | null) => set({ graphId }),
}));
