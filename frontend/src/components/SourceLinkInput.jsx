import React from 'react';
import { ExternalLink } from 'lucide-react';
import { normalizeSpreadsheetInput } from '../features/sheets/model/spreadsheetInput';
import { normalizeYoutubePlaylistInput } from '../features/youtube/model/playlistInput';

const HTTP_PROTOCOL = /^https?:\/\//i;
const OTHER_PROTOCOL = /^[a-z][a-z\d+.-]*:/i;
const DOMAIN_NAME = /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i;

function normalizeHttpUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed || (OTHER_PROTOCOL.test(trimmed) && !HTTP_PROTOCOL.test(trimmed))) return '';

  const candidate = HTTP_PROTOCOL.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? candidate : '';
  } catch {
    return '';
  }
}

function looksLikeUrl(value) {
  return HTTP_PROTOCOL.test(value) || OTHER_PROTOCOL.test(value) || DOMAIN_NAME.test(value) || value.includes('/');
}

export function sourceUrlFromValue(value, sourceType = 'url') {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';

  if (sourceType === 'url' || looksLikeUrl(trimmed)) {
    return normalizeHttpUrl(trimmed);
  }

  const encodedValue = encodeURIComponent(trimmed);
  if (sourceType === 'spreadsheet') return `https://docs.google.com/spreadsheets/d/${encodedValue}/edit`;
  if (sourceType === 'youtube-playlist') return `https://www.youtube.com/playlist?list=${encodedValue}`;
  return '';
}

/** Reduce a pasted provider URL to its bare ID; plain IDs and unknown values are returned unchanged. */
export function resourceIdFromValue(value, sourceType = 'url') {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (sourceType === 'spreadsheet') return normalizeSpreadsheetInput(trimmed);
  if (sourceType === 'youtube-playlist') return normalizeYoutubePlaylistInput(trimmed) || trimmed;
  return trimmed;
}

export function SourceLinkButton({ value, sourceType = 'url', label = '開啟資料來源' }) {
  const href = sourceUrlFromValue(value, sourceType);
  const disabled = !href;

  return (
    <a
      className="source-link-button"
      href={href || undefined}
      target={href ? '_blank' : undefined}
      rel={href ? 'noopener noreferrer' : undefined}
      aria-label={label}
      aria-disabled={disabled}
      title={disabled ? '請先輸入來源網址或 ID' : label}
      tabIndex={disabled ? -1 : 0}
      onClick={(event) => {
        if (disabled) event.preventDefault();
      }}
    >
      <ExternalLink size={17} aria-hidden="true" />
    </a>
  );
}

export default function SourceLinkInput({
  value,
  onChange,
  sourceType = 'url',
  linkLabel = '開啟資料來源',
  className = '',
  onBlur,
  onPaste,
  ...inputProps
}) {
  const idOnly = sourceType === 'spreadsheet' || sourceType === 'youtube-playlist';
  const displayValue = inputProps.readOnly && idOnly ? resourceIdFromValue(value, sourceType) : value || '';
  const emitId = (current, nextId) => {
    if (!onChange || nextId === current) return;
    onChange({ target: { value: nextId }, currentTarget: { value: nextId } });
  };

  return (
    <div className="source-input-row">
      <input
        {...inputProps}
        className={`form-input ${className}`.trim()}
        value={displayValue}
        onChange={onChange}
        onPaste={(event) => {
          onPaste?.(event);
          if (!idOnly || event.defaultPrevented || inputProps.readOnly || inputProps.disabled) return;
          const pasted = event.clipboardData?.getData('text') || '';
          const id = resourceIdFromValue(pasted, sourceType);
          if (id !== pasted.trim()) {
            event.preventDefault();
            emitId(value || '', id);
          }
        }}
        onBlur={(event) => {
          onBlur?.(event);
          if (!idOnly || inputProps.readOnly || inputProps.disabled) return;
          emitId(value || '', resourceIdFromValue(value, sourceType));
        }}
      />
      <SourceLinkButton value={displayValue} sourceType={sourceType} label={linkLabel} />
    </div>
  );
}
