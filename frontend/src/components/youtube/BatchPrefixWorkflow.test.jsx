import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BatchUpdatePage from '../../pages/BatchUpdatePage';
import SheetCopyPage from '../../pages/SheetCopyPage';
import { ToastProvider } from '../Toast';
import { AccountWorkStateProvider } from '../../hooks/useAccountWorkState';
import { api } from '../../services/api';
import { sheetsCopyApi } from '../../features/sheets/api/sheetsCopyApi';
import { sheetsFilterApi } from '../../features/sheets/api/sheetsFilterApi';
import { personKey } from '../../features/sheets/model/personOptions';
import { copyToClipboard } from '../../utils/clipboard';

vi.mock('../../utils/clipboard', () => ({
  copyToClipboard: vi.fn().mockResolvedValue(undefined),
}));

const aliceKey = personKey({ team: 'Team A', person: 'Alice', kind: 'person' });
const bobKey = personKey({ team: 'Team A', person: 'Bob', kind: 'person' });

const authUser = {
  sub: 'workflow-user',
  email: 'creator@example.com',
  youtube: {
    active_slot: 'primary',
    slots: { primary: { authenticated: true, channel_id: 'channel-1', channel_title: 'Main' } },
  },
};

const sysSettings = {
  default_spreadsheet_id: 'sheet-1',
  default_playlist_id: 'playlist-1',
  shared_team_person_filter: { configured: false, team: '', teams: [], query: '', selected_people: [] },
};

describe('Cross-platform MVI_XXXX batch prefix workflow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();

    vi.spyOn(api, 'updateWorkState').mockImplementation(async (key, value) => ({
      version: 1,
      state: { [key]: value },
    }));
    vi.spyOn(api, 'getYoutubeDraftSettings').mockResolvedValue({
      video: {
        spreadsheet_id: 'sheet-1',
        worksheet_name: 'Youtube Video',
        title_column: 'Youtube Title',
        description_column: 'Youtube Description',
      },
      shorts: {
        spreadsheet_id: 'sheet-1',
        worksheet_name: 'Youtube Shorts',
        title_column: 'Shorts Title',
        description_column: 'Shorts Description',
      },
    });
    vi.spyOn(api, 'getSpreadsheetMetadata').mockResolvedValue({
      worksheets: [
        { title: 'Youtube Video', columns: ['Youtube Title', 'Youtube Description'] },
        { title: 'Youtube Shorts', columns: ['Shorts Title', 'Shorts Description'] },
      ],
    });
    vi.spyOn(sheetsCopyApi, 'getSpreadsheetMetadata').mockResolvedValue({
      spreadsheet_id: 'sheet-1',
      worksheets: [{ title: 'Reels 文案', columns: ['Caption'] }],
    });
    vi.spyOn(sheetsCopyApi, 'getCopyableSheetTable').mockResolvedValue({
      spreadsheet_id: 'sheet-1',
      worksheet_name: 'Reels 文案',
      columns: [
        { key: 'column_0', label: '所屬團體', index: 0 },
        { key: 'column_1', label: '人', index: 1 },
        { key: 'column_2', label: 'Reels Caption', index: 2 },
      ],
      rows: [
        {
          row_number: 2,
          team: 'Team A',
          person: 'Alice',
          person_option: 'Alice',
          cells: ['Team A', 'Alice', 'Alice Reels 文案'],
        },
        {
          row_number: 3,
          team: 'Team A',
          person: 'Bob',
          person_option: 'Bob',
          cells: ['Team A', 'Bob', 'Bob Reels 文案'],
        },
      ],
    });
    vi.spyOn(sheetsFilterApi, 'parseSheetOptions').mockResolvedValue({
      teams: ['Team A'],
      people: [
        { team: 'Team A', person: 'Alice', kind: 'person' },
        { team: 'Team A', person: 'Bob', kind: 'person' },
      ],
    });
    vi.spyOn(sheetsFilterApi, 'updateSharedFilter').mockResolvedValue({
      configured: true,
      team: '',
      teams: [],
      query: '',
      selected_people: [],
    });
    vi.spyOn(api, 'getRandomMemberPreview').mockResolvedValue({
      team: 'Team A',
      person: 'Alice',
      values: {},
    });
    vi.spyOn(api, 'getYoutubeEditStatuses').mockResolvedValue({
      channel_id: 'channel-1',
      statuses: {},
    });
    vi.spyOn(api, 'getPlaylistVideos').mockResolvedValue({
      playlist_id: 'playlist-1',
      source: 'youtube-api',
      videos: [
        { video_id: 'yt-1', title: 'MVI_0412_yt', description: '', duration_seconds: 180 },
        { video_id: 'yt-2', title: 'MVI_0415_yt', description: '', duration_seconds: 190 },
        { video_id: 'sh-1', title: 'MVI_0412_shorts', description: '', duration_seconds: 35 },
        { video_id: 'sh-2', title: 'MVI_0415_shorts', description: '', duration_seconds: 40 },
      ],
    });
  });

  it('syncs MVI_XXXX prefixes from Video assignment and applies in one click on Shorts with format filter', async () => {
    const sharedInitialState = {};

    function VideoShortsHarness({ videoType }) {
      return (
        <MemoryRouter>
          <ToastProvider>
            <BatchUpdatePage authUser={authUser} sysSettings={sysSettings} videoType={videoType} />
          </ToastProvider>
        </MemoryRouter>
      );
    }

    const view = render(
      <AccountWorkStateProvider initialState={sharedInitialState}>
        <VideoShortsHarness videoType="Video" />
      </AccountWorkStateProvider>
    );

    const readVideoBtn = await screen.findByRole('button', { name: '讀取 Video 草稿影片' });
    await waitFor(() => expect(readVideoBtn).toBeEnabled());
    fireEvent.click(readVideoBtn);
    await screen.findByText('MVI_0412_yt');

    fireEvent.change(screen.getByLabelText('版本／片長篩選'), { target: { value: 'exclude_shorts_tag' } });
    expect(screen.queryByText('MVI_0412_shorts')).not.toBeInTheDocument();

    const videoSelects = view.container.querySelectorAll('.video-card-assignment select');
    expect(videoSelects).toHaveLength(2);
    fireEvent.change(videoSelects[0], { target: { value: aliceKey } });
    fireEvent.change(videoSelects[1], { target: { value: bobKey } });
    expect(screen.getByText(/本批前綴對應人物（已對應 2 \/ 2 支）/)).toBeInTheDocument();

    view.rerender(
      <AccountWorkStateProvider initialState={sharedInitialState}>
        <VideoShortsHarness videoType="Shorts" />
      </AccountWorkStateProvider>
    );

    const readShortsBtn = await screen.findByRole('button', { name: '讀取 Shorts 草稿影片' });
    await waitFor(() => expect(readShortsBtn).toBeEnabled());
    fireEvent.click(readShortsBtn);
    await screen.findByText('MVI_0412_shorts');

    fireEvent.change(screen.getByLabelText('版本／片長篩選'), { target: { value: 'only_shorts_tag' } });
    fireEvent.click(screen.getByRole('button', { name: /依前綴一鍵套用人物（可套用 2 支）/ }));

    const shortsSelects = view.container.querySelectorAll('.video-card-assignment select');
    expect(shortsSelects).toHaveLength(2);
    expect(shortsSelects[0]).toHaveValue(aliceKey);
    expect(shortsSelects[1]).toHaveValue(bobKey);
  }, 20000);

  it('drives Reels copy queue on SheetCopyPage with independent duplicate-person progress', async () => {
    const initialState = {
      sheet_copy: { spreadsheetId: 'sheet-1', worksheetName: 'Reels 文案', visibleKeys: ['column_2'] },
      creator_batch_prefixes: {
        version: 1,
        entries: [
          { prefix: 'MVI_0412', person: aliceKey, sampleTitle: 'MVI_0412_yt', reelsDone: false },
          { prefix: 'MVI_0415', person: bobKey, sampleTitle: 'MVI_0415_yt', reelsDone: false },
          { prefix: 'MVI_0419', person: aliceKey, sampleTitle: 'MVI_0419_yt', reelsDone: false },
        ],
        syncFromVideoAssign: true,
        autoApplyOnLoad: false,
      },
    };

    render(
      <MemoryRouter>
        <ToastProvider>
          <AccountWorkStateProvider initialState={initialState}>
            <SheetCopyPage sysSettings={sysSettings} onSharedFilterSaved={vi.fn()} />
          </AccountWorkStateProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    const queue = await screen.findByRole('region', { name: '本批 Reels 文案佇列' });
    const firstCard = await within(queue).findByRole('article', { name: 'Reels 佇列 MVI_0412' });
    const thirdCard = within(queue).getByRole('article', { name: 'Reels 佇列 MVI_0419' });
    await waitFor(() => expect(firstCard).toHaveTextContent('Alice Reels 文案'));
    expect(thirdCard).toHaveTextContent('Alice Reels 文案');

    await act(async () => {
      fireEvent.click(within(firstCard).getByRole('button', { name: /複製 #1 文案並標記完成/ }));
    });
    expect(copyToClipboard).toHaveBeenCalledWith('Alice Reels 文案');
    expect(within(firstCard).getByRole('checkbox')).toBeChecked();
    expect(within(thirdCard).getByRole('checkbox')).not.toBeChecked();

    fireEvent.click(within(queue).getByRole('button', { name: /僅顯示待發布（2）/ }));
    expect(within(queue).queryByRole('article', { name: 'Reels 佇列 MVI_0412' })).not.toBeInTheDocument();
    expect(within(queue).getByRole('article', { name: 'Reels 佇列 MVI_0419' })).toBeInTheDocument();
  }, 15000);
});
