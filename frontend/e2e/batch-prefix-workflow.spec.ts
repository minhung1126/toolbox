import { expect, test, type Page, type Route } from '@playwright/test';
import { draftPublishResponses, mockAuthenticatedBackend } from './fixtures';
import { personKey } from '../src/features/sheets/model/personOptions';

test.use({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', reducedMotion: 'reduce' });

const alice = personKey({ team: 'Team A', person: 'Alice', kind: 'person' });
const bob = personKey({ team: 'Team A', person: 'Bob', kind: 'person' });

async function setupPrefixWorkflowBackend(page: Page) {
  const workState: Record<string, unknown> = {
    sheet_copy: { spreadsheetId: 'sheet-prefix', worksheetName: 'Reels 文案', visibleKeys: ['column_2'] },
  };
  await mockAuthenticatedBackend(page, {
    '/api/v1/auth/user': {
      authenticated: true,
      user: { sub: 'prefix-e2e', email: 'prefix@example.test' },
      authorizations: { sheets: { connected: true } },
      youtube: {
        active_slot: 'primary',
        slots: { primary: { authenticated: true, channel_id: 'channel-e2e', channel_title: 'Fixture' } },
      },
    },
    '/api/v1/settings/shared': { default_spreadsheet_id: 'sheet-prefix', default_playlist_id: 'PLprefix' },
    '/api/v1/settings/youtube-drafts': {
      video: {
        spreadsheet_id: 'sheet-prefix',
        worksheet_name: 'Youtube Video',
        title_column: 'Youtube Title',
        description_column: 'Youtube Description',
      },
      shorts: {
        spreadsheet_id: 'sheet-prefix',
        worksheet_name: 'Youtube Shorts',
        title_column: 'Shorts Title',
        description_column: 'Shorts Description',
      },
    },
    '/api/v1/settings/work-state': async (route: Route) => {
      if (route.request().method() === 'PUT') {
        const { key, value } = route.request().postDataJSON();
        workState[key] = value;
      }
      await route.fulfill({ status: 200, json: { version: 1, state: workState } });
    },
    '/api/v1/sheets/metadata': {
      spreadsheet_id: 'sheet-prefix',
      spreadsheet_title: 'Prefix Workflow Fixture',
      worksheets: [
        { title: 'Youtube Video', columns: ['Youtube Title', 'Youtube Description'] },
        { title: 'Youtube Shorts', columns: ['Shorts Title', 'Shorts Description'] },
        { title: 'Reels 文案', columns: ['所屬團體', '人', 'Caption'] },
      ],
    },
    '/api/v1/sheets/parse-options': {
      teams: ['Team A'],
      people: [
        { team: 'Team A', person: 'Alice', kind: 'person' },
        { team: 'Team A', person: 'Bob', kind: 'person' },
      ],
    },
    '/api/v1/sheets/copy-table': {
      spreadsheet_id: 'sheet-prefix',
      worksheet_name: 'Reels 文案',
      columns: [
        { key: 'column_0', label: '所屬團體', index: 0 },
        { key: 'column_1', label: '人', index: 1 },
        { key: 'column_2', label: 'Caption', index: 2 },
      ],
      rows: [
        {
          row_number: 2,
          team: 'Team A',
          person: 'Alice',
          person_option: 'Alice',
          cells: ['Team A', 'Alice', 'Alice Reels Caption'],
        },
        {
          row_number: 3,
          team: 'Team A',
          person: 'Bob',
          person_option: 'Bob',
          cells: ['Team A', 'Bob', 'Bob Reels Caption'],
        },
      ],
    },
    '/api/v1/sheets/random-member-preview': { team: 'Team A', person: 'Alice', values: {} },
    '/api/v1/youtube/playlist-items': {
      playlist_id: 'PLprefix',
      source: 'youtube-api',
      videos: [
        { video_id: 'yt-1', title: 'MVI_0412_yt', description: '', duration_seconds: 185, privacy_status: 'private' },
        { video_id: 'yt-2', title: 'MVI_0415_yt', description: '', duration_seconds: 195, privacy_status: 'private' },
        { video_id: 'sh-1', title: 'MVI_0412_shorts', description: '', duration_seconds: 38, privacy_status: 'private' },
        { video_id: 'sh-2', title: 'MVI_0415_shorts', description: '', duration_seconds: 44, privacy_status: 'private' },
      ],
    },
    '/api/v1/youtube/edit-status': { channel_id: 'channel-e2e', statuses: {} },
    ...draftPublishResponses(),
  });
}

for (const width of [390, 1440]) {
  test(`MVI_XXXX prefix workflow syncs across Video, Shorts, and Reels at ${width}px`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => undefined },
      });
    });
    await page.setViewportSize({ width, height: 1000 });
    await setupPrefixWorkflowBackend(page);

    await page.goto('/youtube/drafts/videos');
    await page.getByRole('button', { name: '讀取 Video 草稿影片', exact: true }).click();
    await page.getByLabel('版本／片長篩選').selectOption('exclude_shorts_tag');

    const videoSelects = page.locator('.video-card-assignment select');
    await expect(videoSelects).toHaveCount(2);
    await videoSelects.nth(0).selectOption(alice);
    await videoSelects.nth(1).selectOption(bob);
    await expect(page.getByText('本批前綴對應人物（已對應 2 / 2 支）')).toBeVisible();

    await page
      .getByRole('navigation', { name: '跨平台創作批次流程' })
      .getByRole('link', { name: '② YT Shorts' })
      .click();
    await expect(page).toHaveURL(/\/youtube\/drafts\/shorts$/);
    await page.getByRole('button', { name: '讀取 Shorts 草稿影片', exact: true }).click();
    await page.getByLabel('版本／片長篩選').selectOption('only_shorts_tag');
    await page.getByRole('button', { name: /依前綴一鍵套用人物（可套用 2 支）/ }).click();

    const shortsSelects = page.locator('.video-card-assignment select');
    await expect(shortsSelects.nth(0)).toHaveValue(alice);
    await expect(shortsSelects.nth(1)).toHaveValue(bob);

    await page
      .getByRole('navigation', { name: '跨平台創作批次流程' })
      .getByRole('link', { name: '⑤ Reels／Sheet 文案' })
      .click();
    await expect(page).toHaveURL(/\/sheets\/copy$/);

    const queue = page.getByRole('region', { name: '本批 Reels 文案佇列' });
    await expect(queue.getByRole('article', { name: 'Reels 佇列 MVI_0412' })).toContainText('Alice Reels Caption');
    await queue.getByRole('button', { name: /複製 #1 文案並標記完成/ }).click();
    await expect(queue.getByRole('article', { name: 'Reels 佇列 MVI_0412' }).getByRole('checkbox')).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}
