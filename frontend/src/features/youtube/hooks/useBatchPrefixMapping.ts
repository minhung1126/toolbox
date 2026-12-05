import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useAccountWorkState from '../../../hooks/useAccountWorkState';
import {
  DEFAULT_BATCH_PREFIX_STATE,
  addManualPrefixesToEntries,
  mergeExtractedPrefixes,
  normalizeBatchPrefixState,
  normalizeManualPrefixInput,
  sortPrefixEntries,
  syncAssignmentsToPrefixes,
  type BatchPrefixEntry,
  type CreatorBatchPrefixesState,
  type VideoLike,
} from '../model/batchPrefix';

function hasExplicitPrefixState(value: unknown): boolean {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Array.isArray((value as Record<string, unknown>).entries)
  );
}

export function useBatchPrefixMapping() {
  const {
    value: workStateValue,
    save: saveWorkState,
    saving: workStateSaving,
    error: workStateError,
  } = useAccountWorkState('creator_batch_prefixes', {});
  const [localState, setLocalState] = useState<CreatorBatchPrefixesState>(() =>
    hasExplicitPrefixState(workStateValue) ? normalizeBatchPrefixState(workStateValue) : DEFAULT_BATCH_PREFIX_STATE
  );
  const stateRef = useRef<CreatorBatchPrefixesState>(localState);
  stateRef.current = localState;

  const lastSyncedJsonRef = useRef<string>(
    hasExplicitPrefixState(workStateValue) ? JSON.stringify(normalizeBatchPrefixState(workStateValue)) : ''
  );

  useEffect(() => {
    if (!hasExplicitPrefixState(workStateValue)) return;
    const normalized = normalizeBatchPrefixState(workStateValue);
    const serialized = JSON.stringify(normalized);
    if (serialized === lastSyncedJsonRef.current) return;
    lastSyncedJsonRef.current = serialized;
    stateRef.current = normalized;
    setLocalState(normalized);
  }, [workStateValue]);

  const commit = useCallback(
    (updater: (current: CreatorBatchPrefixesState) => CreatorBatchPrefixesState) => {
      const current = stateRef.current;
      const candidate = normalizeBatchPrefixState(updater(current));
      const serialized = JSON.stringify(candidate);
      if (serialized === JSON.stringify(current)) {
        return { state: current, changed: false };
      }
      lastSyncedJsonRef.current = serialized;
      stateRef.current = candidate;
      setLocalState(candidate);
      void saveWorkState(candidate, { debounceMs: 350 });
      return { state: candidate, changed: true };
    },
    [saveWorkState]
  );

  const upsertPrefix = useCallback(
    (rawPrefix: string, person: string, sampleTitle?: string) => {
      const prefix = normalizeManualPrefixInput(rawPrefix);
      if (!prefix) return;
      const nextPerson = person === '不編輯' ? '' : String(person || '').trim();
      commit((current) => {
        const existing = current.entries.find((item) => item.prefix === prefix);
        const updatedEntry: BatchPrefixEntry = {
          prefix,
          person: nextPerson,
          ...(sampleTitle?.trim() || existing?.sampleTitle
            ? { sampleTitle: sampleTitle?.trim() || existing?.sampleTitle }
            : {}),
          reelsDone: Boolean(existing?.reelsDone),
        };
        const rest = current.entries.filter((item) => item.prefix !== prefix);
        return {
          ...current,
          entries: sortPrefixEntries([...rest, updatedEntry]),
        };
      });
    },
    [commit]
  );

  const addManualPrefixes = useCallback(
    (rawInput: string) => {
      let addedCount = 0;
      commit((current) => {
        const result = addManualPrefixesToEntries(current.entries, rawInput);
        addedCount = result.addedCount;
        return { ...current, entries: result.entries };
      });
      return addedCount;
    },
    [commit]
  );

  const importFromNames = useCallback(
    (names: string[]) => {
      let addedCount = 0;
      commit((current) => {
        const result = mergeExtractedPrefixes(current.entries, names);
        addedCount = result.addedCount;
        return { ...current, entries: result.entries };
      });
      return addedCount;
    },
    [commit]
  );

  const bulkAssignPrefixes = useCallback(
    (prefixes: string[], person: string) => {
      const targetSet = new Set(prefixes.map((item) => normalizeManualPrefixInput(item)).filter(Boolean));
      if (!targetSet.size) return;
      const nextPerson = person === '不編輯' ? '' : String(person || '').trim();
      commit((current) => ({
        ...current,
        entries: current.entries.map((entry) =>
          targetSet.has(entry.prefix) ? { ...entry, person: nextPerson } : entry
        ),
      }));
    },
    [commit]
  );

  const removePrefix = useCallback(
    (rawPrefix: string) => {
      const prefix = normalizeManualPrefixInput(rawPrefix);
      if (!prefix) return;
      commit((current) => ({
        ...current,
        entries: current.entries.filter((entry) => entry.prefix !== prefix),
      }));
    },
    [commit]
  );

  const recordVideoAssignments = useCallback(
    (videos: VideoLike[], assignments: Record<string, string>) => {
      if (!stateRef.current.syncFromVideoAssign) return false;
      const preview = syncAssignmentsToPrefixes(stateRef.current.entries, videos, assignments);
      if (!preview.changed) return false;
      commit((current) => {
        const result = syncAssignmentsToPrefixes(current.entries, videos, assignments);
        return result.changed ? { ...current, entries: result.entries } : current;
      });
      return true;
    },
    [commit]
  );

  const toggleReelsDone = useCallback(
    (rawPrefix: string, nextDone?: boolean) => {
      const prefix = normalizeManualPrefixInput(rawPrefix);
      if (!prefix) return;
      commit((current) => ({
        ...current,
        entries: current.entries.map((entry) =>
          entry.prefix === prefix
            ? { ...entry, reelsDone: nextDone === undefined ? !entry.reelsDone : Boolean(nextDone) }
            : entry
        ),
      }));
    },
    [commit]
  );

  const markReelsCopied = useCallback(
    (rawPrefix: string) => {
      toggleReelsDone(rawPrefix, true);
    },
    [toggleReelsDone]
  );

  const resetReelsProgress = useCallback(() => {
    commit((current) => ({
      ...current,
      entries: current.entries.map((entry) => ({ ...entry, reelsDone: false })),
    }));
  }, [commit]);

  const clearAllPrefixes = useCallback(() => {
    const previous = [...stateRef.current.entries];
    if (!previous.length) return previous;
    commit((current) => ({ ...current, entries: [] }));
    return previous;
  }, [commit]);

  const restoreEntries = useCallback(
    (entries: BatchPrefixEntry[]) => {
      if (!Array.isArray(entries) || !entries.length) return;
      commit((current) => ({ ...current, entries: sortPrefixEntries(entries) }));
    },
    [commit]
  );

  const setSyncFromVideoAssign = useCallback(
    (nextValue: boolean) => {
      commit((current) => ({ ...current, syncFromVideoAssign: Boolean(nextValue) }));
    },
    [commit]
  );

  const setAutoApplyOnLoad = useCallback(
    (nextValue: boolean) => {
      commit((current) => ({ ...current, autoApplyOnLoad: Boolean(nextValue) }));
    },
    [commit]
  );

  const mappedCount = useMemo(
    () => localState.entries.filter((entry) => entry.person && entry.person !== '不編輯').length,
    [localState.entries]
  );
  const reelsDoneCount = useMemo(
    () => localState.entries.filter((entry) => entry.person && entry.person !== '不編輯' && entry.reelsDone).length,
    [localState.entries]
  );

  return {
    state: localState,
    entries: localState.entries,
    mappedCount,
    reelsDoneCount,
    syncFromVideoAssign: localState.syncFromVideoAssign,
    autoApplyOnLoad: localState.autoApplyOnLoad,
    saving: Boolean(workStateSaving),
    error: workStateError || '',
    upsertPrefix,
    addManualPrefixes,
    importFromNames,
    bulkAssignPrefixes,
    removePrefix,
    recordVideoAssignments,
    toggleReelsDone,
    markReelsCopied,
    resetReelsProgress,
    clearAllPrefixes,
    restoreEntries,
    setSyncFromVideoAssign,
    setAutoApplyOnLoad,
  };
}
