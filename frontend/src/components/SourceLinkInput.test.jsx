import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import SourceLinkInput, { resourceIdFromValue, sourceUrlFromValue } from './SourceLinkInput';

describe('SourceLinkInput', () => {
  it('converts provider IDs into editable source URLs', () => {
    expect(sourceUrlFromValue('sheet-123', 'spreadsheet')).toBe(
      'https://docs.google.com/spreadsheets/d/sheet-123/edit'
    );
    expect(sourceUrlFromValue('playlist-789', 'youtube-playlist')).toBe(
      'https://www.youtube.com/playlist?list=playlist-789'
    );
  });

  it('keeps a directly entered webpage and disables the icon when empty', () => {
    const { rerender } = render(
      <SourceLinkInput value="https://example.com/edit" onChange={() => {}} sourceType="spreadsheet" />
    );

    expect(screen.getByRole('link', { name: '開啟資料來源' })).toHaveAttribute('href', 'https://example.com/edit');

    rerender(<SourceLinkInput value="" onChange={() => {}} sourceType="spreadsheet" />);
    expect(document.querySelector('.source-link-button')).toHaveAttribute('aria-disabled', 'true');
  });

  it('opens scheme-less domains and rejects malformed URL-like values', () => {
    expect(sourceUrlFromValue('docs.example.com/edit', 'spreadsheet')).toBe('https://docs.example.com/edit');
    expect(sourceUrlFromValue(`javascript:${['alert', '(1)'].join('')}`, 'spreadsheet')).toBe('');
    expect(sourceUrlFromValue('https://', 'spreadsheet')).toBe('');
  });

  it('reduces pasted or blurred provider URLs to bare IDs', () => {
    expect(resourceIdFromValue('https://docs.google.com/spreadsheets/d/sheet-123/edit?gid=0', 'spreadsheet')).toBe(
      'sheet-123'
    );
    expect(resourceIdFromValue('https://www.youtube.com/playlist?list=PL789', 'youtube-playlist')).toBe('PL789');
    expect(resourceIdFromValue('sheet-123', 'spreadsheet')).toBe('sheet-123');

    const onChange = vi.fn();
    const { rerender } = render(<SourceLinkInput value="" onChange={onChange} sourceType="spreadsheet" />);
    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { getData: () => 'https://docs.google.com/spreadsheets/d/sheet-123/edit' },
    });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ target: { value: 'sheet-123' } }));

    rerender(
      <SourceLinkInput
        value="https://www.youtube.com/playlist?list=PL789"
        onChange={onChange}
        sourceType="youtube-playlist"
      />
    );
    fireEvent.blur(screen.getByRole('textbox'));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ target: { value: 'PL789' } }));
  });

  it('displays bare IDs in readOnly mode, ignores disabled paste/blur, and preserves published /d/e/ URLs', () => {
    const publishedUrl = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pubhtml';
    expect(resourceIdFromValue(publishedUrl, 'spreadsheet')).toBe(publishedUrl);

    const onChange = vi.fn();
    const { rerender } = render(
      <SourceLinkInput value="https://www.youtube.com/playlist?list=PL789" sourceType="youtube-playlist" readOnly />
    );
    expect(screen.getByRole('textbox')).toHaveValue('PL789');
    expect(screen.getByRole('link', { name: '開啟資料來源' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/playlist?list=PL789'
    );

    rerender(
      <SourceLinkInput
        value="https://docs.google.com/spreadsheets/d/sheet-123/edit"
        onChange={onChange}
        sourceType="spreadsheet"
        disabled
      />
    );
    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { getData: () => 'https://docs.google.com/spreadsheets/d/sheet-456/edit' },
    });
    fireEvent.blur(screen.getByRole('textbox'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
