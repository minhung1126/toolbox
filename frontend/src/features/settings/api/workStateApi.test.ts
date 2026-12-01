import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { workStateApi } from './workStateApi';

vi.mock('../../../services/api', () => ({
  api: { getWorkState: vi.fn(), updateWorkState: vi.fn() },
}));

describe('workStateApi', () => {
  beforeEach(() => vi.clearAllMocks());

  it('preserves feature-specific state and forwards updates without changing the wire contract', async () => {
    const value = { filters: ['a', 'b'], nested: { enabled: true }, optional: null };
    const response = { version: 1 as const, state: { newTool: value } };
    vi.mocked(api.getWorkState).mockResolvedValue(response);
    vi.mocked(api.updateWorkState).mockResolvedValue(response);
    await expect(workStateApi.get()).resolves.toBe(response);
    await expect(workStateApi.update('newTool', value)).resolves.toBe(response);
    expect(api.updateWorkState).toHaveBeenCalledWith('newTool', value);
  });

  it('accepts unversioned legacy responses', async () => {
    vi.mocked(api.getWorkState).mockResolvedValue({ state: {} });
    await expect(workStateApi.get()).resolves.toEqual({ state: {} });
  });

  it.each([
    null,
    {},
    { state: [] },
    { state: null },
    { state: { navigation: true } },
    { state: { tool: [] } },
    { version: 2, state: {} },
  ])('rejects malformed or unsupported responses: %j', async (response) => {
    vi.mocked(api.getWorkState).mockResolvedValue(response as never);
    vi.mocked(api.updateWorkState).mockResolvedValue(response as never);
    await expect(workStateApi.get()).rejects.toThrow('帳號工作狀態回應格式不正確');
    await expect(workStateApi.update('navigation', {})).rejects.toThrow('帳號工作狀態回應格式不正確');
  });

  it('preserves transport errors for the existing retry flow', async () => {
    const error = new Error('連線失敗');
    vi.mocked(api.getWorkState).mockRejectedValue(error);
    vi.mocked(api.updateWorkState).mockRejectedValue(error);
    await expect(workStateApi.get()).rejects.toBe(error);
    await expect(workStateApi.update('navigation', {})).rejects.toBe(error);
  });

  it('rejects a write response that omits or changes the submitted value', async () => {
    vi.mocked(api.updateWorkState).mockResolvedValueOnce({ version: 1, state: {} });
    await expect(workStateApi.update('navigation', { sidebarCollapsed: true })).rejects.toThrow(
      '帳號工作狀態寫入結果不一致'
    );

    vi.mocked(api.updateWorkState).mockResolvedValueOnce({
      version: 1,
      state: { navigation: { sidebarCollapsed: false } },
    });
    await expect(workStateApi.update('navigation', { sidebarCollapsed: true })).rejects.toThrow(
      '帳號工作狀態寫入結果不一致'
    );
  });

  it('normalizes sheet_copy spreadsheetId URLs to bare IDs before sending and confirming', async () => {
    const response = { version: 1 as const, state: { sheet_copy: { spreadsheetId: 'sheet-123', query: 'x' } } };
    vi.mocked(api.updateWorkState).mockResolvedValueOnce(response);

    await expect(
      workStateApi.update('sheet_copy', {
        spreadsheetId: 'https://docs.google.com/spreadsheets/d/sheet-123/edit?gid=0',
        query: 'x',
      })
    ).resolves.toBe(response);
    expect(api.updateWorkState).toHaveBeenCalledWith('sheet_copy', {
      spreadsheetId: 'sheet-123',
      query: 'x',
    });
  });
});
