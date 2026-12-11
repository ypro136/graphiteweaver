import { useState } from 'react';
import { ProjectPicker } from '../components/dialogs/ProjectPicker';
import { useDaemon } from '../hooks/useDaemon';
import { useProjectStore } from '../stores/projectStore';
import { useToastStore } from '../stores/toastStore';

export function ProjectPage() {
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const { createProject } = useDaemon();
  const { currentProject, setCurrentProject } = useProjectStore();
  const addToast = useToastStore(state => state.addToast);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Projects</h1>
        <button
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          onClick={() => setIsPickerOpen(true)}
        >
          Open Project
        </button>
      </div>

      {currentProject ? (
        <div className="rounded-lg border border-border p-4">
          <p className="text-sm text-muted-foreground">Current project</p>
          <p className="text-lg font-medium">{currentProject.name}</p>
          <p className="text-sm text-muted-foreground">{currentProject.path}</p>
        </div>
      ) : (
        <p className="text-muted-foreground">No project selected. Open a project to get started.</p>
      )}

      <ProjectPicker
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        onSelect={project => {
          setCurrentProject(project);
          addToast({ message: `Opened ${project.name}`, type: 'success' });
        }}
        onCreate={async (name, path) => {
          const project = await createProject(name, path);
          setCurrentProject(project);
          setIsPickerOpen(false);
          addToast({ message: `Created ${name} at ${path}`, type: 'success' });
        }}
      />
    </div>
  );
}
