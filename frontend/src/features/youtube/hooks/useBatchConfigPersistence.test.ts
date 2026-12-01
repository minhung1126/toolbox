import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBatchWorkflowState } from './useBatchWorkflowState';
import { useBatchConfigPersistence } from './useBatchConfigPersistence';
import { youtubeBatchApi } from '../api/youtubeBatchApi';

vi.mock('../api/youtubeBatchApi', async () => {
  const { normalizeYoutubePlaylistInput } =
    await vi.importActual<typeof import('../model/playlistInput')>('../model/playlistInput');
  return {
    youtubeBatchApi: { updateDraftSettings: vi.fn(), updatePlaylist: vi.fn() },
    normalizeYoutubePlaylistInput,
  };
});

describe('account-scoped batch persistence', () => {
  afterEach(() => vi.useRealTimers());
  it('cancels queued draft and playlist saves on an account switch', async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    const hook = renderHook(
      ({ account }) => {
        const model = useBatchWorkflowState(
          {
            spreadsheetId: 'sheet',
            worksheetName: 'Sheet1',
            titleColumn: 'title',
            descriptionColumn: 'description',
            playlistId: 'playlist',
          },
          {}
        );
        return useBatchConfigPersistence({
          state: model.state,
          setters: model.setters,
          authUser: { sub: account },
          videoType: 'Video',
          toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() },
        });
      },
      { initialProps: { account: 'first' } }
    );
    act(() => {
      hook.result.current.scheduleDraftSave();
      hook.result.current.schedulePlaylistSave('new-playlist');
    });
    hook.rerender({ account: 'second' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(youtubeBatchApi.updateDraftSettings).not.toHaveBeenCalled();
    expect(youtubeBatchApi.updatePlaylist).not.toHaveBeenCalled();
  });

  it('persists normalized IDs and reduces workflow display values for scheduleDraftSave, schedulePlaylistSave, and saveDraftConfig', async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(youtubeBatchApi.updateDraftSettings).mockResolvedValue({
      status: 'success',
      video_type: 'Video',
      config: {
        spreadsheet_id: 'sheet-1',
        playlist_id: 'PL_1',
        worksheet_name: 'Sheet1',
        title_column: 'title',
        description_column: 'description',
      },
    });
    vi.mocked(youtubeBatchApi.updatePlaylist).mockResolvedValue({
      status: 'success',
      default_playlist_id: 'PL_1',
    });

    const hook = renderHook(() => {
      const model = useBatchWorkflowState(
        {
          spreadsheetId: 'https://docs.google.com/spreadsheets/d/sheet-1/edit',
          worksheetName: 'Sheet1',
          titleColumn: 'title',
          descriptionColumn: 'description',
          playlistId: 'https://www.youtube.com/playlist?list=PL_1',
        },
        {}
      );
      return {
        model,
        persistence: useBatchConfigPersistence({
          state: model.state,
          setters: model.setters,
          authUser: { sub: 'owner-1' },
          videoType: 'Video',
          toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() },
        }),
      };
    });

    await act(async () => {
      hook.result.current.persistence.scheduleDraftSave();
      await vi.advanceTimersByTimeAsync(800);
    });

    expect(youtubeBatchApi.updateDraftSettings).toHaveBeenCalledWith('Video', {
      spreadsheet_id: 'sheet-1',
      worksheet_name: 'Sheet1',
      title_column: 'title',
      description_column: 'description',
      playlist_id: 'PL_1',
    });
    expect(hook.result.current.model.state.spreadsheetId).toBe('sheet-1');
    expect(hook.result.current.model.state.playlistId).toBe('PL_1');

    act(() => {
      hook.result.current.model.setters.setPlaylistId('https://www.youtube.com/playlist?list=PL_2');
      hook.result.current.persistence.schedulePlaylistSave('https://www.youtube.com/playlist?list=PL_2');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(youtubeBatchApi.updatePlaylist).toHaveBeenCalledWith({ playlistId: 'PL_2' });
    expect(hook.result.current.model.state.playlistId).toBe('PL_2');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(youtubeBatchApi.updateDraftSettings).toHaveBeenLastCalledWith(
      'Video',
      expect.objectContaining({ playlist_id: 'PL_2' })
    );

    act(() => {
      hook.result.current.model.setters.setSpreadsheetId('https://docs.google.com/spreadsheets/d/sheet-3/edit');
      hook.result.current.model.setters.setPlaylistId('https://www.youtube.com/playlist?list=PL_3');
    });
    await act(async () => {
      await hook.result.current.persistence.saveDraftConfig();
    });
    expect(youtubeBatchApi.updateDraftSettings).toHaveBeenLastCalledWith(
      'Video',
      expect.objectContaining({ spreadsheet_id: 'sheet-3', playlist_id: 'PL_3' })
    );
    expect(hook.result.current.model.state.spreadsheetId).toBe('sheet-3');
    expect(hook.result.current.model.state.playlistId).toBe('PL_3');
  });
});
