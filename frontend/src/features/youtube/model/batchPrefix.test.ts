import { describe, expect, it } from 'vitest';
import {
  addManualPrefixesToEntries,
  applyPrefixesToVideos,
  extractClipPrefix,
  findMatchingPrefixEntry,
  formatDurationSeconds,
  matchesClipPrefix,
  matchesVideoFormatFilter,
  mergeExtractedPrefixes,
  normalizeBatchPrefixState,
  normalizeManualPrefixInput,
  syncAssignmentsToPrefixes,
} from './batchPrefix';

describe('batchPrefix model', () => {
  it('extracts camera, date, compact, and numeric prefixes while ignoring non-prefix titles', () => {
    expect(extractClipPrefix('MVI_0412_yt.mp4')).toBe('MVI_0412');
    expect(extractClipPrefix('mvi-0412直式.MP4')).toBe('MVI_0412');
    expect(extractClipPrefix('_MG_1234_reels.mov')).toBe('_MG_1234');
    expect(extractClipPrefix('IMG_9021 (1)')).toBe('IMG_9021');
    expect(extractClipPrefix('20261205_01_yt')).toBe('20261205_01');
    expect(extractClipPrefix('C0042_shorts.mp4')).toBe('C0042');
    expect(extractClipPrefix('GH011234_reels.mp4')).toBe('GH011234');
    expect(extractClipPrefix('01_開場.mp4')).toBe('01');

    // Already-edited Chinese/descriptive titles must not produce false prefixes.
    expect(extractClipPrefix('舊標題一')).toBe('');
    expect(extractClipPrefix('新的待處理影片')).toBe('');
    expect(extractClipPrefix('20261205 李多慧')).toBe('');
  });

  it('normalizes manual prefix inputs including pasted filenames and custom tags', () => {
    expect(normalizeManualPrefixInput('MVI_0412_reels.mp4')).toBe('MVI_0412');
    expect(normalizeManualPrefixInput('  ldh  ')).toBe('LDH');
    expect(normalizeManualPrefixInput('  ')).toBe('');
  });

  it('matches clip prefixes with numeric and alpha boundary safety', () => {
    expect(matchesClipPrefix('MVI_1234_yt.mp4', 'MVI_1234')).toBe(true);
    expect(matchesClipPrefix('MVI_1234直式', 'MVI_1234')).toBe(true);
    expect(matchesClipPrefix('MVI_1234 shorts', 'MVI_1234')).toBe(true);
    expect(matchesClipPrefix('MVI_1234', 'MVI_123')).toBe(false);
    expect(matchesClipPrefix('MVI_123_yt', 'MVI_123')).toBe(true);
    expect(matchesClipPrefix('LDH_01', 'LDH')).toBe(true);
    expect(matchesClipPrefix('LDHX_01', 'LDH')).toBe(false);
  });

  it('prefers the longest matching prefix entry', () => {
    const entries = [
      { prefix: 'MVI_04', person: 'p1' },
      { prefix: 'MVI_0412', person: 'p2' },
    ];
    expect(findMatchingPrefixEntry('MVI_0412_shorts.mp4', entries)?.person).toBe('p2');
  });

  it('merges extracted prefixes and sorts naturally without losing assignments', () => {
    const first = mergeExtractedPrefixes(
      [{ prefix: 'MVI_0412', person: 'person:["Team","person","Alice"]', reelsDone: true }],
      ['MVI_0412_shorts.mp4', 'MVI_0402_yt.mp4', '舊標題一']
    );
    expect(first.addedCount).toBe(1);
    expect(first.entries.map((entry) => entry.prefix)).toEqual(['MVI_0402', 'MVI_0412']);
    expect(first.entries[1]).toMatchObject({
      prefix: 'MVI_0412',
      person: 'person:["Team","person","Alice"]',
      reelsDone: true,
    });
  });

  it('parses and adds manual prefixes separated by commas or newlines', () => {
    const { entries, addedCount } = addManualPrefixesToEntries([], 'MVI_0412_yt.mp4, MVI_0415\nLDH');
    expect(addedCount).toBe(3);
    expect(entries.map((e) => e.prefix)).toEqual(['LDH', 'MVI_0412', 'MVI_0415']);
  });

  it('syncs assignments only when videos contain extractable prefixes', () => {
    const noPrefixSync = syncAssignmentsToPrefixes([], [{ video_id: 'v1', title: '舊標題一' }], {
      v1: 'person:["Team","person","Alice"]',
    });
    expect(noPrefixSync.changed).toBe(false);

    const prefixSync = syncAssignmentsToPrefixes(
      [],
      [
        { video_id: 'v1', title: 'MVI_0412_yt' },
        { video_id: 'v2', title: 'MVI_0415_yt' },
      ],
      {
        v1: 'person:["Team","person","Alice"]',
        v2: '不編輯',
      }
    );
    expect(prefixSync.changed).toBe(true);
    expect(prefixSync.entries).toEqual([
      {
        prefix: 'MVI_0412',
        person: 'person:["Team","person","Alice"]',
        sampleTitle: 'MVI_0412_yt',
        reelsDone: false,
      },
    ]);
  });

  it('applies prefix mappings to target videos and respects onlyUnassigned', () => {
    const entries = [
      { prefix: 'MVI_0412', person: 'alice' },
      { prefix: 'MVI_0415', person: 'bob' },
    ];
    const videos = [
      { video_id: 's1', title: 'MVI_0412_shorts' },
      { video_id: 's2', title: 'MVI_0415_shorts' },
      { video_id: 's3', title: '其他影片' },
    ];

    const first = applyPrefixesToVideos(videos, { s1: 'existing', s2: '不編輯' }, entries, {
      onlyUnassigned: true,
    });
    expect(first.assignments).toEqual({ s1: 'existing', s2: 'bob' });
    expect(first.matchedCount).toBe(1);
    expect(first.changedCount).toBe(1);

    const overwrite = applyPrefixesToVideos(videos, { s1: 'existing', s2: '不編輯' }, entries, {
      onlyUnassigned: false,
    });
    expect(overwrite.assignments).toEqual({ s1: 'alice', s2: 'bob' });
    expect(overwrite.matchedCount).toBe(2);
    expect(overwrite.changedCount).toBe(2);
  });

  it('filters videos by shorts tag and duration and formats duration strings', () => {
    const longVideo = { video_id: 'v1', title: 'MVI_0412_yt', duration_seconds: 185 };
    const shortTagVideo = { video_id: 'v2', title: 'MVI_0412_shorts', duration_seconds: 42 };
    const shortNoTag = { video_id: 'v3', title: 'MVI_0412_直式', duration_seconds: 55 };
    const unknownDuration = { video_id: 'v4', title: 'MVI_0413_yt' };

    expect(matchesVideoFormatFilter(longVideo, 'exclude_shorts_tag')).toBe(true);
    expect(matchesVideoFormatFilter(shortTagVideo, 'exclude_shorts_tag')).toBe(false);
    expect(matchesVideoFormatFilter(shortNoTag, 'only_shorts_tag')).toBe(true);
    expect(matchesVideoFormatFilter(longVideo, 'over_60s')).toBe(true);
    expect(matchesVideoFormatFilter(shortTagVideo, 'over_60s')).toBe(false);
    expect(matchesVideoFormatFilter(unknownDuration, 'over_60s')).toBe(true);
    expect(matchesVideoFormatFilter(shortTagVideo, '60s_or_less')).toBe(true);
    expect(matchesVideoFormatFilter(unknownDuration, '60s_or_less')).toBe(false);

    expect(formatDurationSeconds(185)).toBe('3:05');
    expect(formatDurationSeconds(3723)).toBe('1:02:03');
    expect(formatDurationSeconds(null)).toBe('');
  });

  it('safely normalizes arbitrary persisted or mocked work state', () => {
    expect(normalizeBatchPrefixState({})).toEqual({
      version: 1,
      entries: [],
      syncFromVideoAssign: true,
      autoApplyOnLoad: false,
    });
    expect(normalizeBatchPrefixState({ assignments: { v1: 'alice' } })).toEqual({
      version: 1,
      entries: [],
      syncFromVideoAssign: true,
      autoApplyOnLoad: false,
    });
  });
});
