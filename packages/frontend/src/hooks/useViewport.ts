import { useCallback, useEffect, useState } from 'react';
import { useGraphStore } from '../stores/graphStore';
import type { Viewport } from '@xyflow/react';

const STORAGE_KEY = 'graphiteweaver-viewport';

export function useViewport() {
  const { viewport, setViewport } = useGraphStore();
  const [savedViewport, setSavedViewport] = useState<Viewport | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        setSavedViewport(JSON.parse(stored));
      } catch {
        // Ignore parse errors
      }
    }
  }, []);

  const saveViewport = useCallback((vp: Viewport) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vp));
    setSavedViewport(vp);
  }, []);

  const setViewportWithPersistence = useCallback(
    (vp: Viewport) => {
      setViewport(vp);
      saveViewport(vp);
    },
    [setViewport]
  );

  return {
    viewport,
    savedViewport,
    setViewport: setViewportWithPersistence,
  };
}
