import React, { useMemo, useState } from 'react';
import { Check, Clipboard, Film, RotateCcw } from 'lucide-react';
import { Button } from '../../shared/ui';
import { personKey, personLabel } from '../../features/sheets/model/personOptions';
import { copyToClipboard } from '../../utils/clipboard';

export default function ReelsBatchQueuePanel({
  entries = [],
  availablePeople = [],
  rows = [],
  visibleColumns = [],
  localFileMap = {},
  sourceReady = false,
  sourceStale = false,
  onUpsertPrefix,
  onToggleReelsDone,
  onMarkReelsCopied,
  onResetReelsProgress,
  onCopyStatus,
}) {
  const [onlyPending, setOnlyPending] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const rowMapByPerson = useMemo(() => {
    const map = new Map();
    for (const row of rows) {
      const key = personKey({ team: row.team || '', person: row.person || '', kind: row.person ? 'person' : 'team' });
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return map;
  }, [rows]);

  if (!entries.length) return null;

  const mappedCount = entries.filter((entry) => entry.person && entry.person !== '不編輯').length;
  const doneCount = entries.filter((entry) => entry.person && entry.person !== '不編輯' && entry.reelsDone).length;
  const displayEntries = onlyPending ? entries.filter((entry) => !entry.reelsDone) : entries;

  const copyTextAndRecord = async (text, statusText, id, markDonePrefix = '') => {
    try {
      await copyToClipboard(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? '' : current)), 1400);
      if (markDonePrefix) onMarkReelsCopied?.(markDonePrefix);
      onCopyStatus?.(statusText);
    } catch (error) {
      onCopyStatus?.(`複製失敗：${error.message}`);
    }
  };

  return (
    <section className="glass-panel card-padding reels-queue-panel" aria-label="本批 Reels 文案佇列">
      <div className="reels-queue-header">
        <div>
          <strong>
            <Film size={17} aria-hidden="true" /> 本批 Reels／社群文案一鍵複製佇列（已完成 {doneCount} /{' '}
            {mappedCount || entries.length} 支）
          </strong>
          <p className="section-desc">
            依本批前綴順序排列（同一個人出現多支影片會各自保留完成勾選）。點擊「複製文案並標記完成」會複製目前勾選欄位的文字。
          </p>
        </div>
        <div className="reels-queue-controls">
          <Button
            type="button"
            variant={!onlyPending ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setOnlyPending(false)}
          >
            全部佇列（{entries.length}）
          </Button>
          <Button
            type="button"
            variant={onlyPending ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setOnlyPending(true)}
          >
            僅顯示待發布（{entries.filter((entry) => !entry.reelsDone).length}）
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={doneCount === 0}
            onClick={() => onResetReelsProgress?.()}
          >
            <RotateCcw size={14} aria-hidden="true" /> 重設完成狀態
          </Button>
        </div>
      </div>

      {!sourceReady || sourceStale ? (
        <p className="filter-panel-status">請先確認上方 Google Sheet 資料來源並刷新，即可在此直接一鍵複製文案。</p>
      ) : !visibleColumns.length ? (
        <p className="filter-panel-status">請在下方「顯示內容」至少勾選一個欄位（例如 IG / Reels 文案欄位）。</p>
      ) : displayEntries.length === 0 ? (
        <p className="filter-panel-status">所有佇列項目皆已完成！</p>
      ) : (
        <div className="reels-queue-list">
          {displayEntries.map((entry, idx) => {
            const matchedRows = entry.person ? rowMapByPerson.get(entry.person) || [] : [];
            const matchedFile = localFileMap[entry.prefix] || '';
            const peopleOptions = [
              ...new Set([...availablePeople, entry.person].filter((person) => person && person !== '不編輯')),
            ];
            return (
              <article
                key={entry.prefix}
                className={`reels-queue-card${entry.reelsDone ? ' is-done' : ''}`}
                aria-label={`Reels 佇列 ${entry.prefix}`}
              >
                <div className="reels-queue-card-head">
                  <div className="reels-queue-card-title">
                    <span className="batch-prefix-code">{entry.prefix}</span>
                    <strong className="reels-queue-person-name">
                      {entry.person ? personLabel(entry.person) : '尚未指定人物'}
                    </strong>
                    {(matchedFile || entry.sampleTitle) && (
                      <small className="text-muted">
                        {matchedFile ? `Reels 檔案：${matchedFile}` : entry.sampleTitle}
                      </small>
                    )}
                  </div>
                  <div className="reels-queue-card-status">
                    {!entry.person && (
                      <select
                        className="form-select"
                        value=""
                        aria-label={`指定 ${entry.prefix} 人物`}
                        onChange={(event) => onUpsertPrefix?.(entry.prefix, event.target.value)}
                      >
                        <option value="">選擇人物…</option>
                        {peopleOptions.map((person) => (
                          <option key={person} value={person}>
                            {personLabel(person)}
                          </option>
                        ))}
                      </select>
                    )}
                    <label className="batch-prefix-inline-check">
                      <input
                        type="checkbox"
                        checked={Boolean(entry.reelsDone)}
                        onChange={(event) => onToggleReelsDone?.(entry.prefix, event.target.checked)}
                      />
                      <span>已完成</span>
                    </label>
                  </div>
                </div>

                {!entry.person ? (
                  <p className="filter-panel-status">請先選擇此片段對應的人物。</p>
                ) : matchedRows.length === 0 ? (
                  <p className="filter-panel-status">目前工作表找不到「{personLabel(entry.person)}」的資料列。</p>
                ) : (
                  <div className="reels-queue-rows">
                    {matchedRows.map((row) => {
                      const combinedText =
                        visibleColumns.length === 1
                          ? String(row.cells[visibleColumns[0].index] ?? '')
                          : visibleColumns
                              .map((column) => String(row.cells[column.index] ?? ''))
                              .filter((text) => text.trim().length > 0)
                              .join('\n\n');
                      const cardKey = `${entry.prefix}:${row.row_number}`;
                      const copied = copiedId === cardKey;
                      return (
                        <div key={row.row_number} className="reels-queue-row-content">
                          <div className="reels-queue-fields">
                            {visibleColumns.map((column) => {
                              const cellValue = String(row.cells[column.index] ?? '');
                              const fieldId = `${cardKey}:${column.key}`;
                              return (
                                <div key={column.key} className="reels-queue-field">
                                  <div className="reels-queue-field-head">
                                    <span className="reels-queue-field-label">{column.label}</span>
                                    {visibleColumns.length > 1 && (
                                      <button
                                        type="button"
                                        className="reels-queue-field-copy"
                                        onClick={() =>
                                          copyTextAndRecord(
                                            cellValue,
                                            `已複製 ${entry.prefix}「${column.label}」`,
                                            fieldId
                                          )
                                        }
                                      >
                                        {copiedId === fieldId ? '已複製' : `複製 ${column.label}`}
                                      </button>
                                    )}
                                  </div>
                                  <pre className="reels-queue-preview">{cellValue || '（空白）'}</pre>
                                </div>
                              );
                            })}
                          </div>
                          <div className="reels-queue-row-actions">
                            <Button
                              type="button"
                              variant={entry.reelsDone ? 'secondary' : 'primary'}
                              size="sm"
                              onClick={() =>
                                copyTextAndRecord(
                                  combinedText,
                                  `已複製 ${entry.prefix}（${personLabel(entry.person)}）文案並標記完成`,
                                  cardKey,
                                  entry.prefix
                                )
                              }
                            >
                              {copied ? (
                                <Check size={14} aria-hidden="true" />
                              ) : (
                                <Clipboard size={14} aria-hidden="true" />
                              )}
                              {matchedRows.length > 1
                                ? `複製第 ${row.row_number} 列文案並標記完成`
                                : `複製 #${idx + 1} 文案並標記完成`}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
