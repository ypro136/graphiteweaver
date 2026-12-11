import { HashRouter, Routes, Route } from 'react-router-dom';
import { EditorPage } from './pages/EditorPage';
import { ProjectPage } from './pages/ProjectPage';
import { SettingsPage } from './pages/SettingsPage';
import { SkillsPage } from './pages/SkillsPage';
import { CheckpointsPage } from './pages/CheckpointsPage';
import { ToastContainer } from './components/ui/ToastContainer';
import { MigrationToastContainer } from './components/dialogs/MigrationToast';
import { useThemeStore } from './stores/themeStore';
import { DaemonProvider } from './contexts/DaemonContext';
import type { ReactNode } from 'react';
import { Component, useEffect } from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '20px', color: 'red' }}>
          <h2>Something went wrong</h2>
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {this.state.error?.message}
            {this.state.error?.stack}
          </pre>
        </div>
      );
    }

    return this.props.children;
  }
}

export function App() {
  useEffect(() => {
    useThemeStore.getState().initialize();
  }, []);

  return (
    <HashRouter>
      <ErrorBoundary>
        <DaemonProvider>
          <div className="h-screen">
            <Routes>
              <Route path="/" element={<EditorPage />} />
              <Route path="/projects" element={<ProjectPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/skills" element={<SkillsPage />} />
              <Route path="/checkpoints" element={<CheckpointsPage />} />
            </Routes>
            <ToastContainer />
            <MigrationToastContainer />
          </div>
        </DaemonProvider>
      </ErrorBoundary>
    </HashRouter>
  );
}
