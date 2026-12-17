import { useCallback, useEffect, useRef, useState } from 'react';
import { cloneSolidShadingSettings } from '../engine/FlameRenderer';
import { clonePostProcessSettings } from '../engine/postProcess';
import { clonePreset } from '../engine/presets';
import type { FlamePreset } from '../types/flame';

export interface FlameHistoryEntry {
  flame: FlamePreset;
  selectedTransformId: string | null;
  signature: string;
}

export interface UseFlameHistoryOptions {
  currentFlame: FlamePreset;
  selectedTransformId: string | null;
  signature: string;
  onRestore: (entry: FlameHistoryEntry) => void;
  maxHistory?: number;
  debounceMs?: number;
}

export interface UseFlameHistoryResult {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undo: () => boolean;
  redo: () => boolean;
  clearHistory: () => void;
}

function cloneFlameDeep(flame: FlamePreset): FlamePreset {
  const cloned = clonePreset(flame);
  return {
    ...cloned,
    postProcess: clonePostProcessSettings(flame.postProcess),
    shading3D: cloneSolidShadingSettings(flame.shading3D),
  };
}

function createEntry(
  flame: FlamePreset,
  selectedTransformId: string | null,
  signature: string
): FlameHistoryEntry {
  return {
    flame: cloneFlameDeep(flame),
    selectedTransformId,
    signature,
  };
}

function cloneEntry(entry: FlameHistoryEntry): FlameHistoryEntry {
  return {
    flame: cloneFlameDeep(entry.flame),
    selectedTransformId: entry.selectedTransformId,
    signature: entry.signature,
  };
}

function pushCapped<T>(stack: T[], item: T, max: number): void {
  stack.push(item);
  if (stack.length > max) {
    stack.splice(0, stack.length - max);
  }
}

export function useFlameHistory({
  currentFlame,
  selectedTransformId,
  signature,
  onRestore,
  maxHistory = 100,
  debounceMs = 350,
}: UseFlameHistoryOptions): UseFlameHistoryResult {
  const pastRef = useRef<FlameHistoryEntry[]>([]);
  const presentRef = useRef<FlameHistoryEntry>(
    createEntry(currentFlame, selectedTransformId, signature)
  );
  const futureRef = useRef<FlameHistoryEntry[]>([]);
  const pendingEntryRef = useRef<FlameHistoryEntry | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const isRestoringRef = useRef<boolean>(false);

  const latestFlameRef = useRef<FlamePreset>(currentFlame);
  const latestSelectedIdRef = useRef<string | null>(selectedTransformId);
  const onRestoreRef = useRef(onRestore);

  latestFlameRef.current = currentFlame;
  latestSelectedIdRef.current = selectedTransformId;
  onRestoreRef.current = onRestore;

  const [counts, setCounts] = useState<{ undoCount: number; redoCount: number }>({
    undoCount: 0,
    redoCount: 0,
  });

  const syncCounts = useCallback(() => {
    const undoCount = Math.min(
      maxHistory,
      pastRef.current.length + (pendingEntryRef.current !== null ? 1 : 0)
    );
    const redoCount = futureRef.current.length;
    setCounts((prev) =>
      prev.undoCount === undoCount && prev.redoCount === redoCount
        ? prev
        : { undoCount, redoCount }
    );
  }, [maxHistory]);

  const cancelDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const commitPending = useCallback(() => {
    cancelDebounce();
    if (pendingEntryRef.current === null) return;
    pushCapped(pastRef.current, presentRef.current, maxHistory);
    presentRef.current = pendingEntryRef.current;
    pendingEntryRef.current = null;
    syncCounts();
  }, [cancelDebounce, maxHistory, syncCounts]);

  useEffect(() => {
    if (isRestoringRef.current) {
      isRestoringRef.current = false;
      presentRef.current = {
        ...presentRef.current,
        signature,
      };
      return;
    }

    if (signature === presentRef.current.signature) {
      if (pendingEntryRef.current !== null) {
        cancelDebounce();
        pendingEntryRef.current = null;
        syncCounts();
      }
      return;
    }

    const nextEntry = createEntry(
      latestFlameRef.current,
      latestSelectedIdRef.current,
      signature
    );

    // Any new edit clears the redo stack
    futureRef.current = [];

    const prevRefState = pendingEntryRef.current ?? presentRef.current;
    const isDiscreteStructuralChange =
      nextEntry.flame.id !== prevRefState.flame.id ||
      nextEntry.flame.transforms.length !== prevRefState.flame.transforms.length ||
      nextEntry.flame.finalTransforms.length !== prevRefState.flame.finalTransforms.length;

    if (isDiscreteStructuralChange) {
      cancelDebounce();
      if (pendingEntryRef.current !== null) {
        pushCapped(pastRef.current, presentRef.current, maxHistory);
        presentRef.current = pendingEntryRef.current;
        pendingEntryRef.current = null;
      }
      pushCapped(pastRef.current, presentRef.current, maxHistory);
      presentRef.current = nextEntry;
      syncCounts();
      return;
    }

    pendingEntryRef.current = nextEntry;
    syncCounts();

    cancelDebounce();
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      commitPending();
    }, debounceMs);
  }, [cancelDebounce, commitPending, debounceMs, maxHistory, signature, syncCounts]);

  useEffect(() => {
    return () => {
      cancelDebounce();
    };
  }, [cancelDebounce]);

  const undo = useCallback((): boolean => {
    if (pendingEntryRef.current !== null) {
      commitPending();
    } else {
      cancelDebounce();
    }

    if (pastRef.current.length === 0) {
      syncCounts();
      return false;
    }

    const previous = pastRef.current.pop()!;
    pushCapped(futureRef.current, presentRef.current, maxHistory);
    presentRef.current = previous;
    isRestoringRef.current = true;
    syncCounts();
    onRestoreRef.current(cloneEntry(previous));
    return true;
  }, [cancelDebounce, commitPending, maxHistory, syncCounts]);

  const redo = useCallback((): boolean => {
    cancelDebounce();
    if (pendingEntryRef.current !== null) {
      futureRef.current = [];
      syncCounts();
      return false;
    }

    if (futureRef.current.length === 0) {
      return false;
    }

    const next = futureRef.current.pop()!;
    pushCapped(pastRef.current, presentRef.current, maxHistory);
    presentRef.current = next;
    isRestoringRef.current = true;
    syncCounts();
    onRestoreRef.current(cloneEntry(next));
    return true;
  }, [cancelDebounce, maxHistory, syncCounts]);

  const clearHistory = useCallback(() => {
    cancelDebounce();
    pastRef.current = [];
    futureRef.current = [];
    pendingEntryRef.current = null;
    presentRef.current = createEntry(
      latestFlameRef.current,
      latestSelectedIdRef.current,
      signature
    );
    syncCounts();
  }, [cancelDebounce, signature, syncCounts]);

  return {
    canUndo: counts.undoCount > 0,
    canRedo: counts.redoCount > 0,
    undoCount: counts.undoCount,
    redoCount: counts.redoCount,
    undo,
    redo,
    clearHistory,
  };
}
