export interface BatchPrefixEntry {
  prefix: string;
  person: string;
  sampleTitle?: string;
  reelsDone?: boolean;
}

export interface CreatorBatchPrefixesState {
  version: 1;
  entries: BatchPrefixEntry[];
  syncFromVideoAssign: boolean;
  autoApplyOnLoad: boolean;
}

export type VideoFormatFilter = 'all' | 'exclude_shorts_tag' | 'only_shorts_tag' | 'over_60s' | '60s_or_less';

export interface VideoLike {
  video_id: string;
  title?: string;
  description?: string;
  duration_seconds?: number | null;
}

export const DEFAULT_BATCH_PREFIX_STATE: CreatorBatchPrefixesState = Object.freeze({
  version: 1,
  entries: [],
  syncFromVideoAssign: true,
  autoApplyOnLoad: false,
}) as CreatorBatchPrefixesState;

const MEDIA_EXTENSION_RE = /\.(mp4|mov|mkv|avi|webm|m4v)$/i;
const CAMERA_UNDERSCORE_RE = /^(_?[A-Za-z]{2,6})[_-](\d{3,8})(?=$|[^0-9])/;
const DATE_SEQ_RE = /^(\d{6,8})[_-](\d{1,4})(?=$|[^0-9])/;
const CAMERA_COMPACT_RE = /^([A-Za-z]{1,4})(\d{3,8})(?=$|[^0-9])/;
const NUMERIC_PREFIX_RE = /^(\d{1,4})(?=[\s_.\-（(【[])/;
const SHORTS_TAG_RE = /(?:^|[\s_.#-])(shorts?|直式|9x16|vertical|reels?)(?:$|[\s_.-])/i;

const naturalCollator = new Intl.Collator('zh-TW', { numeric: true, sensitivity: 'base' });

export function stripMediaExtension(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .replace(MEDIA_EXTENSION_RE, '')
    .trim();
}

export function normalizePrefixKey(prefix: string): string {
  const cleaned = stripMediaExtension(prefix);
  if (!cleaned) return '';
  return cleaned
    .replace(/[A-Za-z]+/g, (letters) => letters.toUpperCase())
    .replace(/[-－]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractClipPrefix(rawTitleOrFilename: string): string {
  const cleaned = stripMediaExtension(rawTitleOrFilename);
  if (!cleaned) return '';

  const cameraMatch = CAMERA_UNDERSCORE_RE.exec(cleaned);
  if (cameraMatch) {
    return `${cameraMatch[1].toUpperCase()}_${cameraMatch[2]}`;
  }

  const dateMatch = DATE_SEQ_RE.exec(cleaned);
  if (dateMatch) {
    return `${dateMatch[1]}_${dateMatch[2]}`;
  }

  const compactMatch = CAMERA_COMPACT_RE.exec(cleaned);
  if (compactMatch) {
    return `${compactMatch[1].toUpperCase()}${compactMatch[2]}`;
  }

  const numericMatch = NUMERIC_PREFIX_RE.exec(cleaned);
  if (numericMatch) {
    return numericMatch[1];
  }

  return '';
}

export function normalizeManualPrefixInput(raw: string): string {
  const extracted = extractClipPrefix(raw);
  if (extracted) return extracted;
  const normalized = normalizePrefixKey(raw);
  return normalized ? normalized.slice(0, 80) : '';
}

export function matchesClipPrefix(titleOrFilename: string, prefix: string): boolean {
  const normalizedTarget = normalizePrefixKey(titleOrFilename);
  const normalizedPrefix = normalizePrefixKey(prefix);
  if (!normalizedTarget || !normalizedPrefix) return false;
  if (!normalizedTarget.startsWith(normalizedPrefix)) return false;
  if (normalizedTarget.length === normalizedPrefix.length) return true;

  const lastChar = normalizedPrefix[normalizedPrefix.length - 1];
  const nextChar = normalizedTarget[normalizedPrefix.length];
  if (/[0-9]/.test(lastChar)) {
    return !/[0-9]/.test(nextChar);
  }
  if (/[A-Z]/.test(lastChar)) {
    return !/[A-Z0-9]/.test(nextChar);
  }
  return true;
}

export function sortPrefixEntries(entries: BatchPrefixEntry[]): BatchPrefixEntry[] {
  return [...entries].sort((left, right) => naturalCollator.compare(left.prefix, right.prefix));
}

export function normalizeBatchPrefixState(raw: unknown): CreatorBatchPrefixesState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: 1, entries: [], syncFromVideoAssign: true, autoApplyOnLoad: false };
  }
  const source = raw as Record<string, unknown>;
  const rawEntries = Array.isArray(source.entries) ? source.entries : [];
  const byKey = new Map<string, BatchPrefixEntry>();
  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const prefix = normalizeManualPrefixInput(typeof record.prefix === 'string' ? record.prefix : '');
    if (!prefix) continue;
    const person = typeof record.person === 'string' ? record.person.trim() : '';
    const sampleTitle = typeof record.sampleTitle === 'string' ? record.sampleTitle.trim() : '';
    const reelsDone = Boolean(record.reelsDone);
    const existing = byKey.get(prefix);
    byKey.set(prefix, {
      prefix,
      person: person || existing?.person || '',
      ...(sampleTitle || existing?.sampleTitle ? { sampleTitle: sampleTitle || existing?.sampleTitle } : {}),
      reelsDone: Boolean(reelsDone || existing?.reelsDone),
    });
  }
  return {
    version: 1,
    entries: sortPrefixEntries([...byKey.values()]),
    syncFromVideoAssign: source.syncFromVideoAssign === undefined ? true : Boolean(source.syncFromVideoAssign),
    autoApplyOnLoad: Boolean(source.autoApplyOnLoad),
  };
}

export function findMatchingPrefixEntry(titleOrFilename: string, entries: BatchPrefixEntry[]): BatchPrefixEntry | null {
  const ordered = [...entries]
    .map((entry) => ({ entry, key: normalizePrefixKey(entry.prefix) }))
    .filter((item) => Boolean(item.key))
    .sort((a, b) => b.key.length - a.key.length);

  for (const item of ordered) {
    if (matchesClipPrefix(titleOrFilename, item.entry.prefix)) {
      return item.entry;
    }
  }
  return null;
}

export function mergeExtractedPrefixes(
  existing: BatchPrefixEntry[],
  names: string[]
): { entries: BatchPrefixEntry[]; addedCount: number } {
  const byKey = new Map<string, BatchPrefixEntry>();
  for (const entry of existing) {
    const key = normalizeManualPrefixInput(entry.prefix);
    if (!key) continue;
    byKey.set(key, { ...entry, prefix: key });
  }

  let addedCount = 0;
  for (const name of names) {
    const trimmed = String(name || '').trim();
    const prefix = extractClipPrefix(trimmed);
    if (!prefix) continue;
    const current = byKey.get(prefix);
    if (!current) {
      byKey.set(prefix, {
        prefix,
        person: '',
        ...(trimmed ? { sampleTitle: trimmed } : {}),
        reelsDone: false,
      });
      addedCount += 1;
    } else if (!current.sampleTitle && trimmed) {
      byKey.set(prefix, { ...current, sampleTitle: trimmed });
    }
  }

  return {
    entries: sortPrefixEntries([...byKey.values()]),
    addedCount,
  };
}

export function parseManualPrefixesInput(rawInput: string): string[] {
  const tokens = String(rawInput || '')
    .split(/[\n,，、;；\s]+/)
    .map((token) => normalizeManualPrefixInput(token))
    .filter(Boolean);
  return [...new Set(tokens)];
}

export function addManualPrefixesToEntries(
  existing: BatchPrefixEntry[],
  rawInput: string
): { entries: BatchPrefixEntry[]; addedCount: number } {
  const prefixes = parseManualPrefixesInput(rawInput);
  const byKey = new Map<string, BatchPrefixEntry>();
  for (const entry of existing) {
    const key = normalizeManualPrefixInput(entry.prefix);
    if (!key) continue;
    byKey.set(key, { ...entry, prefix: key });
  }
  let addedCount = 0;
  for (const prefix of prefixes) {
    if (!byKey.has(prefix)) {
      byKey.set(prefix, { prefix, person: '', reelsDone: false });
      addedCount += 1;
    }
  }
  return {
    entries: sortPrefixEntries([...byKey.values()]),
    addedCount,
  };
}

export function syncAssignmentsToPrefixes(
  existing: BatchPrefixEntry[],
  videos: VideoLike[],
  assignments: Record<string, string>
): { entries: BatchPrefixEntry[]; changed: boolean } {
  const byKey = new Map<string, BatchPrefixEntry>();
  for (const entry of existing) {
    const key = normalizeManualPrefixInput(entry.prefix);
    if (!key) continue;
    byKey.set(key, { ...entry, prefix: key });
  }

  let changed = false;
  for (const video of videos) {
    const person = String(assignments?.[video.video_id] || '').trim();
    if (!person || person === '不編輯') continue;
    const title = String(video.title || '').trim();
    const matched = findMatchingPrefixEntry(title, [...byKey.values()]);
    const prefix = matched?.prefix || extractClipPrefix(title);
    if (!prefix) continue;

    const current = byKey.get(prefix);
    if (!current) {
      byKey.set(prefix, {
        prefix,
        person,
        ...(title ? { sampleTitle: title } : {}),
        reelsDone: false,
      });
      changed = true;
    } else if (current.person !== person || (!current.sampleTitle && title)) {
      byKey.set(prefix, {
        ...current,
        person,
        ...(title && !current.sampleTitle ? { sampleTitle: title } : {}),
      });
      changed = true;
    }
  }

  if (!changed) {
    return { entries: existing, changed: false };
  }
  return { entries: sortPrefixEntries([...byKey.values()]), changed: true };
}

export function applyPrefixesToVideos(
  targetVideos: VideoLike[],
  currentAssignments: Record<string, string>,
  entries: BatchPrefixEntry[],
  { onlyUnassigned = false }: { onlyUnassigned?: boolean } = {}
): { assignments: Record<string, string>; matchedCount: number; changedCount: number } {
  const nextAssignments = { ...currentAssignments };
  const activeEntries = entries.filter((entry) => entry.person && entry.person !== '不編輯');
  let matchedCount = 0;
  let changedCount = 0;

  for (const video of targetVideos) {
    const current = String(nextAssignments[video.video_id] || '').trim();
    if (onlyUnassigned && current && current !== '不編輯') continue;
    const matched = findMatchingPrefixEntry(video.title || '', activeEntries);
    if (!matched) continue;
    matchedCount += 1;
    if (current !== matched.person) {
      nextAssignments[video.video_id] = matched.person;
      changedCount += 1;
    }
  }

  return { assignments: nextAssignments, matchedCount, changedCount };
}

export function matchesVideoFormatFilter(video: VideoLike, filter: VideoFormatFilter): boolean {
  if (!filter || filter === 'all') return true;
  const text = `${video.title || ''} ${video.description || ''}`;
  const hasShortsTag = SHORTS_TAG_RE.test(text);
  const duration =
    typeof video.duration_seconds === 'number' && Number.isFinite(video.duration_seconds)
      ? video.duration_seconds
      : null;

  if (filter === 'exclude_shorts_tag') return !hasShortsTag;
  if (filter === 'only_shorts_tag') return hasShortsTag;
  if (filter === 'over_60s') return duration === null ? true : duration > 60;
  if (filter === '60s_or_less') return duration === null ? false : duration <= 60;
  return true;
}

export function formatDurationSeconds(seconds: unknown): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
