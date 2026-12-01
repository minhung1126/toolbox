import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { api } from '../services/api';
import YouTubeSettingsPage, { normalizeSlotRecord } from './YouTubeSettingsPage';

vi.mock('../services/api', () => ({
  api: {
    updateYoutubeQuota: vi.fn(),
    updateYoutubePlaylist: vi.fn(),
    updateYoutubeRoutingMode: vi.fn(),
    updateYoutubeSlotConfig: vi.fn(),
    getYoutubeAuthUrl: vi.fn(),
    activateYoutubeSlot: vi.fn(),
    disconnectYoutube: vi.fn(),
  },
  normalizeYoutubePlaylistInput: (value) => {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) return '';
    if (/^[A-Za-z0-9_-]{1,128}$/.test(trimmed)) return trimmed;
    try {
      const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      if (!/(^|\.)youtube\.com$/i.test(parsed.hostname) && parsed.hostname.toLowerCase() !== 'youtu.be') return '';
      const playlistId = parsed.searchParams.get('list')?.trim() || '';
      return /^[A-Za-z0-9_-]{1,128}$/.test(playlistId) ? playlistId : '';
    } catch {
      return '';
    }
  },
}));

const primarySlot = {
  label: 'Primary',
  configured: true,
  enabled: true,
  authenticated: true,
  can_be_active: true,
  user: { email: 'creator@example.com' },
  channel_id: 'channel-1',
  channel_title: 'Creator Channel',
  quota_limit: 10000,
  safety_buffer_units: 1000,
};
const secondarySlot = {
  label: 'Secondary',
  configured: true,
  enabled: true,
  authenticated: false,
  can_be_active: false,
  quota_limit: 9000,
  safety_buffer_units: 900,
};

function renderPage(overrides = {}) {
  let props = {
    authUser: {
      youtube: { active_slot: 'primary', slots: { primary: primarySlot, secondary: secondarySlot } },
    },
    sysSettings: { default_playlist_id: 'saved-playlist', quota_limit: 10000, safety_buffer_units: 1000 },
    refreshSettings: vi.fn().mockResolvedValue({}),
    refreshAuthUser: vi.fn().mockResolvedValue({}),
    ...overrides,
  };
  const content = () => (
    <MemoryRouter
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      initialEntries={['/youtube/settings/connections']}
    >
      <ToastProvider>
        <YouTubeSettingsPage {...props} />
      </ToastProvider>
    </MemoryRouter>
  );
  const view = render(content());
  return {
    ...view,
    rerenderPage: (nextProps) => {
      props = { ...props, ...nextProps };
      view.rerender(content());
    },
  };
}

describe('YouTubeSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.updateYoutubeQuota.mockImplementation(({ slot, quotaLimit, safetyBufferUnits }) =>
      Promise.resolve({ status: 'success', slot, quota_limit: quotaLimit, safety_buffer_units: safetyBufferUnits })
    );
    api.updateYoutubePlaylist.mockImplementation(({ playlistId }) =>
      Promise.resolve({ status: 'success', default_playlist_id: playlistId })
    );
    api.updateYoutubeRoutingMode.mockImplementation((mode) =>
      Promise.resolve({ status: 'success', routing_mode: mode })
    );
    api.updateYoutubeSlotConfig.mockImplementation((slot, patch) =>
      Promise.resolve({
        status: 'success',
        slot,
        label: patch.label || (slot === 'primary' ? 'Primary' : 'Secondary'),
        configured: true,
        enabled: true,
        quota_limit: 10000,
        safety_buffer_units: 1000,
      })
    );
    api.getYoutubeAuthUrl.mockResolvedValue({ auth_url: 'https://accounts.google.com/oauth' });
    api.activateYoutubeSlot.mockImplementation((slot) =>
      Promise.resolve({ status: 'youtube_slot_activated', active_slot: slot })
    );
    api.disconnectYoutube.mockImplementation((slot) => Promise.resolve({ status: 'youtube_disconnected', slot }));
  });

  it('preserves backend channel_mismatch and an explicit can_be_active false', () => {
    expect(
      normalizeSlotRecord('secondary', {
        authenticated: true,
        can_be_active: false,
        channel_mismatch: true,
      })
    ).toMatchObject({
      authenticated: true,
      can_be_active: false,
      channel_mismatch: true,
    });
  });

  it('labels OAuth credential fields and exposes the secret visibility state', () => {
    renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: '修改憑證' })[0]);

    expect(screen.getByLabelText('槽位顯示名稱 (Label)')).toHaveValue('Primary');
    expect(screen.getByLabelText('OAuth Client ID')).toBeInTheDocument();
    const secret = screen.getByLabelText('OAuth Client Secret');
    expect(secret).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: '顯示 OAuth Client Secret' }));
    expect(secret).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: '隱藏 OAuth Client Secret' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('preserves edited settings on auth refresh while updating untouched fields', () => {
    const authUser = {
      sub: 'creator',
      youtube: {
        routing_mode: 'auto_primary',
        active_slot: 'primary',
        slots: { primary: primarySlot, secondary: secondarySlot },
      },
    };
    const { rerenderPage } = renderPage({ authUser, section: 'routing' });
    fireEvent.change(screen.getByLabelText('路由模式 (Routing Mode)'), { target: { value: 'manual' } });
    fireEvent.change(document.getElementById('primary-quota-limit'), { target: { value: '12345' } });
    fireEvent.change(document.getElementById('secondary-quota-buffer'), { target: { value: '' } });

    const refreshedUser = {
      ...authUser,
      youtube: {
        ...authUser.youtube,
        slots: {
          primary: { ...primarySlot, quota_limit: 15000, safety_buffer_units: 1200 },
          secondary: { ...secondarySlot, safety_buffer_units: 950 },
        },
      },
    };
    rerenderPage({ authUser: refreshedUser });
    rerenderPage({ authUser: JSON.parse(JSON.stringify(refreshedUser)) });

    expect(screen.getByLabelText('路由模式 (Routing Mode)')).toHaveValue('manual');
    expect(document.getElementById('primary-quota-limit')).toHaveValue(12345);
    expect(document.getElementById('primary-quota-buffer')).toHaveValue(1200);
    expect(document.getElementById('secondary-quota-buffer')).toHaveValue(null);

    rerenderPage({ authUser: { ...refreshedUser, sub: 'another-creator' } });
    expect(screen.getByLabelText('路由模式 (Routing Mode)')).toHaveValue('auto_primary');
    expect(document.getElementById('primary-quota-limit')).toHaveValue(15000);
    expect(document.getElementById('secondary-quota-buffer')).toHaveValue(950);
  });

  it('keeps another slot and routing draft when refreshing after a quota save', async () => {
    const authUser = {
      sub: 'creator',
      youtube: {
        routing_mode: 'auto_primary',
        active_slot: 'primary',
        slots: { primary: primarySlot, secondary: secondarySlot },
      },
    };
    const refreshAuthUser = vi.fn(async () => {
      view.rerenderPage({
        authUser: {
          ...authUser,
          youtube: {
            ...authUser.youtube,
            slots: { primary: { ...primarySlot, quota_limit: 8000 }, secondary: { ...secondarySlot } },
          },
        },
      });
    });
    const view = renderPage({ authUser, refreshAuthUser, section: 'routing' });
    fireEvent.change(screen.getByLabelText('路由模式 (Routing Mode)'), { target: { value: 'manual' } });
    fireEvent.change(document.getElementById('primary-quota-limit'), { target: { value: '8000' } });
    fireEvent.change(document.getElementById('secondary-quota-limit'), { target: { value: '7000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '儲存 slot 設定' })[0]);

    await waitFor(() => expect(refreshAuthUser).toHaveBeenCalled());
    expect(api.updateYoutubeQuota).toHaveBeenCalledWith({
      slot: 'primary',
      quotaLimit: 8000,
      safetyBufferUnits: 1000,
    });
    expect(document.getElementById('primary-quota-limit')).toHaveValue(8000);
    expect(document.getElementById('secondary-quota-limit')).toHaveValue(7000);
    expect(screen.getByLabelText('路由模式 (Routing Mode)')).toHaveValue('manual');
    expect(screen.queryByText(/您已修改 Primary 的配額設定/)).not.toBeInTheDocument();
    expect(screen.getByText(/您已修改 Secondary 的配額設定/)).toBeInTheDocument();
  });

  it('saves quota and playlist through separate actions without crossing unsaved drafts', async () => {
    renderPage();

    fireEvent.change(screen.getByPlaceholderText('YouTube Playlist ID 或網址'), {
      target: { value: 'https://www.youtube.com/playlist?list=PL_unsaved' },
    });
    fireEvent.change(document.getElementById('primary-quota-limit'), { target: { value: '8000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '儲存 slot 設定' })[0]);

    await waitFor(() =>
      expect(api.updateYoutubeQuota).toHaveBeenCalledWith({
        slot: 'primary',
        quotaLimit: 8000,
        safetyBufferUnits: 1000,
      })
    );
    expect(api.updateYoutubePlaylist).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.getByRole('button', { name: '儲存預設播放清單' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '儲存預設播放清單' }));
    await waitFor(() =>
      expect(api.updateYoutubePlaylist).toHaveBeenCalledWith({
        playlistId: 'PL_unsaved',
      })
    );
    await waitFor(() => expect(screen.getByPlaceholderText('YouTube Playlist ID 或網址')).toHaveValue('PL_unsaved'));
  });

  it('does not report a quota write as saved when the confirmation disagrees', async () => {
    const refreshSettings = vi.fn().mockResolvedValue({});
    api.updateYoutubeQuota.mockResolvedValueOnce({
      status: 'success',
      slot: 'primary',
      quota_limit: 9000,
      safety_buffer_units: 1000,
    });
    renderPage({ refreshSettings });

    fireEvent.change(document.getElementById('primary-quota-limit'), { target: { value: '8000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '儲存 slot 設定' })[0]);

    expect((await screen.findAllByText(/YouTube 設定操作結果無法確認/)).length).toBeGreaterThan(0);
    expect(refreshSettings).not.toHaveBeenCalled();
    expect(screen.queryByText('Primary 設定已儲存。')).not.toBeInTheDocument();
  });

  it('reports a confirmed quota write separately from a failed settings refresh', async () => {
    const refreshSettings = vi.fn().mockRejectedValue(new Error('refresh unavailable'));
    const refreshAuthUser = vi.fn().mockResolvedValue({});
    renderPage({ refreshSettings, refreshAuthUser });

    fireEvent.change(document.getElementById('primary-quota-limit'), { target: { value: '8000' } });
    fireEvent.click(screen.getAllByRole('button', { name: '儲存 slot 設定' })[0]);

    expect((await screen.findAllByText(/操作已完成，但畫面更新失敗/)).length).toBeGreaterThan(0);
    expect(refreshAuthUser).toHaveBeenCalled();
    expect(screen.queryByText(/儲存失敗：refresh unavailable/)).not.toBeInTheDocument();
  });

  it('keeps a failed manual playlist save unsaved and allows clearing the saved playlist', async () => {
    api.updateYoutubePlaylist.mockRejectedValueOnce(new Error('write rejected'));
    renderPage({ section: 'playlist' });

    fireEvent.change(screen.getByPlaceholderText('YouTube Playlist ID 或網址'), {
      target: { value: 'PL_new' },
    });
    fireEvent.click(screen.getByRole('button', { name: '儲存預設播放清單' }));
    expect(await screen.findByText('自動儲存失敗，請手動儲存')).toBeInTheDocument();
    expect(screen.queryByText('已自動儲存')).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('YouTube Playlist ID 或網址'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存預設播放清單' }));
    await waitFor(() => expect(api.updateYoutubePlaylist).toHaveBeenLastCalledWith({ playlistId: '' }));
    expect(await screen.findByText('已自動儲存')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('YouTube Playlist ID 或網址')).toHaveValue('');
  });

  it('confirms every disconnect and explains the active-slot impact', async () => {
    renderPage({
      authUser: {
        youtube: {
          routing_mode: 'manual',
          active_slot: 'primary',
          slots: {
            primary: primarySlot,
            secondary: { ...secondarySlot, authenticated: true, can_be_active: true },
          },
        },
      },
    });

    fireEvent.click(screen.getAllByRole('button', { name: '斷開' })[0]);
    expect(screen.getByRole('dialog')).toHaveTextContent('目前作用中的');
    expect(screen.getByRole('dialog')).toHaveTextContent('新的 YouTube request 將暫時無法執行');
    expect(api.disconnectYoutube).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    fireEvent.click(screen.getAllByRole('button', { name: '斷開' })[1]);
    expect(screen.getByRole('dialog')).toHaveTextContent('目前作用中的 request context 不受影響');
    fireEvent.click(screen.getByRole('button', { name: '確認斷開' }));

    await waitFor(() => expect(api.disconnectYoutube).toHaveBeenCalledWith('secondary', { confirm: true }));
  });

  it('locks conflicting authorization controls while one OAuth operation is running', async () => {
    let rejectAuth;
    api.getYoutubeAuthUrl.mockReturnValue(
      new Promise((resolve, reject) => {
        rejectAuth = reject;
      })
    );
    renderPage({
      authUser: {
        youtube: {
          active_slot: 'primary',
          slots: { primary: primarySlot, secondary: { ...secondarySlot, authenticated: false, can_be_active: true } },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: '重新授權' }));
    await waitFor(() => expect(api.getYoutubeAuthUrl).toHaveBeenCalledWith('primary'));
    expect(screen.getByRole('button', { name: '連結此 slot' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '斷開' })).toBeDisabled();

    rejectAuth(new Error('測試取消'));
    await waitFor(() => expect(screen.getByRole('button', { name: '連結此 slot' })).toBeEnabled());
  });

  it('flushes pending playlist change on unmount', async () => {
    const { unmount } = renderPage({ section: 'playlist' });
    fireEvent.change(screen.getByPlaceholderText('YouTube Playlist ID 或網址'), {
      target: { value: 'https://www.youtube.com/playlist?list=PL_unmount_flush' },
    });
    expect(api.updateYoutubePlaylist).not.toHaveBeenCalled();

    unmount();

    await waitFor(() =>
      expect(api.updateYoutubePlaylist).toHaveBeenCalledWith({
        playlistId: 'PL_unmount_flush',
      })
    );
  });
});
