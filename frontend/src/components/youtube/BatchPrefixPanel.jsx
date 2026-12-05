import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, FolderOpen, Plus, RotateCcw, Sparkles, Tag, Trash2, Users, Wand2 } from 'lucide-react';
import { Button } from '../../shared/ui';
import ConfirmDialog from '../ConfirmDialog';
import { personLabel } from '../../features/sheets/model/personOptions';
import { applyPrefixesToVideos, extractClipPrefix } from '../../features/youtube/model/batchPrefix';

export default function BatchPrefixPanel({
  mode = 'youtube',
  entries = [],
  availablePeople = [],
  videos = [],
  assignments = {},
  onApplyToVideos,
  onApplyPeopleFilter,
  localFileMap = {},
  onLocalFilesMatched,
  onUpsertPrefix,
  onAddManualPrefixes,
  onImportFromNames,
  onBulkAssignPrefixes,
  onRemovePrefix,
  onClearAllPrefixes,
  onRestoreEntries,
  syncFromVideoAssign = true,
  onSyncFromVideoAssignChange,
  autoApplyOnLoad = false,
  onAutoApplyOnLoadChange,
  disabled = false,
  onNotify,
}) {
  const inputId = useId();
  const fileInputRef = useRef(null);
  const lastClickedIndexRef = useRef(null);
  const [expanded, setExpanded] = useState(() => entries.length > 0);
  const [manualInput, setManualInput] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [selectedPrefixes, setSelectedPrefixes] = useState([]);
  const [bulkPerson, setBulkPerson] = useState('');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [undoEntries, setUndoEntries] = useState(null);

  useEffect(() => {
    const valid = new Set(entries.map((entry) => entry.prefix));
    setSelectedPrefixes((current) => {
      const next = current.filter((prefix) => valid.has(prefix));
      return next.length === current.length ? current : next;
    });
  }, [entries]);

  useEffect(() => {
    if (!undoEntries) return undefined;
    const timer = window.setTimeout(() => setUndoEntries(null), 6000);
    return () => window.clearTimeout(timer);
  }, [undoEntries]);

  const mappedEntries = useMemo(() => entries.filter((entry) => entry.person && entry.person !== '不編輯'), [entries]);
  const uniqueBatchPeople = useMemo(() => [...new Set(mappedEntries.map((entry) => entry.person))], [mappedEntries]);
  const applyPreview = useMemo(
    () => applyPrefixesToVideos(videos, assignments, entries, { onlyUnassigned }),
    [assignments, entries, onlyUnassigned, videos]
  );
  const extractableVideoCount = useMemo(
    () => videos.filter((video) => Boolean(extractClipPrefix(video.title || ''))).length,
    [videos]
  );

  const notify = (message, tone = 'info') => {
    onNotify?.(message, tone);
  };

  const handleAddManual = (event) => {
    event?.preventDefault();
    if (!manualInput.trim()) return;
    const added = onAddManualPrefixes?.(manualInput) || 0;
    setManualInput('');
    setExpanded(true);
    notify(added > 0 ? `已新增 ${added} 組前綴` : '輸入的前綴已在清單中或格式空白', added > 0 ? 'success' : 'info');
  };

  const handleExtractFromVideos = () => {
    const names = videos.map((video) => video.title || '').filter(Boolean);
    const added = onImportFromNames?.(names) || 0;
    setExpanded(true);
    if (added > 0) {
      notify(`已從目前影片擷取 ${added} 組新前綴`, 'success');
    } else {
      notify(extractableVideoCount ? '目前影片的前綴皆已在對照表中' : '目前影片標題未偵測到 MVI_XXXX 等前綴', 'info');
    }
  };

  const handleLocalFilesSelected = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const names = files.map((file) => file.name);
    const added = onImportFromNames?.(names) || 0;
    onLocalFilesMatched?.(files);
    setExpanded(true);
    const extractedCount = names.filter((name) => Boolean(extractClipPrefix(name))).length;
    notify(
      extractedCount
        ? `已讀取 ${files.length} 個檔案，擷取 ${extractedCount} 個前綴（新增 ${added} 組）`
        : '所選檔案名稱未偵測到前綴，請確認檔名開頭或手動輸入前綴',
      extractedCount ? 'success' : 'warning'
    );
  };

  const handlePrefixCheckbox = (index, prefix, shiftKey) => {
    setSelectedPrefixes((current) => {
      if (shiftKey && lastClickedIndexRef.current !== null && lastClickedIndexRef.current !== index) {
        const start = Math.min(lastClickedIndexRef.current, index);
        const end = Math.max(lastClickedIndexRef.current, index);
        const rangePrefixes = entries.slice(start, end + 1).map((item) => item.prefix);
        return [...new Set([...current, ...rangePrefixes])];
      }
      lastClickedIndexRef.current = index;
      return current.includes(prefix) ? current.filter((item) => item !== prefix) : [...current, prefix];
    });
  };

  const handleBulkAssign = () => {
    if (!selectedPrefixes.length || !bulkPerson) return;
    onBulkAssignPrefixes?.(selectedPrefixes, bulkPerson);
    notify(`已將 ${selectedPrefixes.length} 組前綴設為 ${personLabel(bulkPerson)}`, 'success');
    setSelectedPrefixes([]);
  };

  const handleConfirmClear = () => {
    const previous = onClearAllPrefixes?.() || [];
    setClearConfirmOpen(false);
    setSelectedPrefixes([]);
    if (previous.length) {
      setUndoEntries(previous);
      notify(`已清空 ${previous.length} 組批次前綴`, 'info');
    }
  };

  return (
    <section className="glass-panel card-padding batch-prefix-panel" aria-label="本批前綴對應人物">
      <div className="batch-prefix-header">
        <div className="batch-prefix-heading">
          <div className="batch-prefix-title-row">
            <strong>
              <Tag size={17} aria-hidden="true" />
              本批前綴對應人物（已對應 {mappedEntries.length} / {entries.length} 支）
            </strong>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-expanded={expanded}
              onClick={() => setExpanded((current) => !current)}
            >
              {expanded ? (
                <>
                  <ChevronUp size={15} aria-hidden="true" /> 收合對照表
                </>
              ) : (
                <>
                  <ChevronDown size={15} aria-hidden="true" /> 展開對照表
                </>
              )}
            </Button>
          </div>
          <p className="section-desc">
            {mode === 'youtube'
              ? '只要針對同一批片段（如 MVI_0412）設定一次人物，無論橫式正片或直式 Shorts 皆可一鍵套用，並同步帶入 Reels 文案佇列。'
              : '沿用 YouTube 階段記錄的本批前綴，或直接選取本機 Reels 檔案自動配對文案順序與人物。'}
          </p>
        </div>

        <div className="batch-prefix-quick-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            multiple
            hidden
            onChange={handleLocalFilesSelected}
            aria-label={mode === 'reels' ? '選擇本機 Reels 影片檔案' : '選擇本機影片檔案'}
          />

          {mode === 'youtube' && (
            <>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={disabled || applyPreview.matchedCount === 0}
                onClick={() => onApplyToVideos?.({ onlyUnassigned })}
              >
                <Wand2 size={15} aria-hidden="true" />
                依前綴一鍵套用人物（可套用 {applyPreview.matchedCount} 支）
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled || videos.length === 0}
                onClick={handleExtractFromVideos}
              >
                <Sparkles size={15} aria-hidden="true" />
                從目前影片擷取前綴
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen size={15} aria-hidden="true" />
                選取本機影片檔擷取前綴
              </Button>
              <label className="batch-prefix-inline-check">
                <input
                  type="checkbox"
                  checked={onlyUnassigned}
                  disabled={disabled}
                  onChange={(event) => setOnlyUnassigned(event.target.checked)}
                />
                <span>只套用未指定影片</span>
              </label>
            </>
          )}

          {mode === 'reels' && (
            <>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen size={15} aria-hidden="true" />
                選取本機 Reels 影片檔擷取／核對前綴
              </Button>
              {onApplyPeopleFilter && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled || uniqueBatchPeople.length === 0}
                  onClick={() => {
                    onApplyPeopleFilter(uniqueBatchPeople);
                    notify(`已套用本批 ${uniqueBatchPeople.length} 位人物至篩選`, 'success');
                  }}
                >
                  <Users size={15} aria-hidden="true" />
                  只篩選本批人物（{uniqueBatchPeople.length} 人）
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {undoEntries && (
        <div className="person-selection-undo" role="status">
          已清空前綴對照表（{undoEntries.length} 組）
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              onRestoreEntries?.(undoEntries);
              setUndoEntries(null);
            }}
          >
            <RotateCcw size={14} aria-hidden="true" /> 復原已清空的前綴
          </Button>
        </div>
      )}

      {expanded && (
        <div className="batch-prefix-body">
          <form className="batch-prefix-add-form" onSubmit={handleAddManual}>
            <div className="form-group batch-prefix-input-group">
              <label className="form-label" htmlFor={inputId}>
                手動新增前綴或貼上檔名（逗號／空白／換行分隔）
              </label>
              <input
                id={inputId}
                type="text"
                className="form-input"
                value={manualInput}
                disabled={disabled}
                onChange={(event) => setManualInput(event.target.value)}
                placeholder="例如：MVI_0412_yt.mp4, MVI_0415, MVI_0418"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm" disabled={disabled || !manualInput.trim()}>
              <Plus size={15} aria-hidden="true" /> 新增前綴
            </Button>
          </form>

          {entries.length > 0 && (
            <div className="batch-prefix-bulk-bar">
              <div className="batch-prefix-bulk-select-actions">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() => setSelectedPrefixes(entries.map((entry) => entry.prefix))}
                >
                  全選前綴
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled || selectedPrefixes.length === 0}
                  onClick={() => setSelectedPrefixes([])}
                >
                  清除勾選（{selectedPrefixes.length}）
                </Button>
              </div>
              <div className="batch-prefix-bulk-assign">
                <select
                  className="form-select"
                  value={bulkPerson}
                  disabled={disabled}
                  aria-label="批次指定前綴人物"
                  onChange={(event) => setBulkPerson(event.target.value)}
                >
                  <option value="">批次選擇人物…</option>
                  <option value="不編輯">清除指定</option>
                  {[...new Set([...availablePeople, bulkPerson].filter((p) => p && p !== '不編輯'))].map((person) => (
                    <option key={person} value={person}>
                      {personLabel(person)}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={disabled || !selectedPrefixes.length || !bulkPerson}
                  onClick={handleBulkAssign}
                >
                  套用到已勾選前綴
                </Button>
              </div>
            </div>
          )}

          {entries.length === 0 ? (
            <p className="filter-panel-status">
              目前尚未建立前綴對照。可先「從目前影片擷取前綴」、「選取本機影片檔」，或在上方貼上如 <code>MVI_0412</code>
              。
            </p>
          ) : (
            <ul className="batch-prefix-list">
              {entries.map((entry, index) => {
                const options = [
                  ...new Set([...availablePeople, entry.person].filter((person) => person && person !== '不編輯')),
                ];
                const checked = selectedPrefixes.includes(entry.prefix);
                const matchedFile = localFileMap[entry.prefix] || '';
                return (
                  <li key={entry.prefix} className={`batch-prefix-row${entry.person ? ' is-mapped' : ''}`}>
                    <label className="batch-prefix-row-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        aria-label={`選取前綴 ${entry.prefix}`}
                        onChange={(event) =>
                          handlePrefixCheckbox(index, entry.prefix, Boolean(event.nativeEvent?.shiftKey))
                        }
                      />
                      <span className="batch-prefix-code">{entry.prefix}</span>
                    </label>
                    <div className="batch-prefix-row-meta">
                      {(matchedFile || entry.sampleTitle) && (
                        <small className="text-muted" title={matchedFile || entry.sampleTitle}>
                          {matchedFile ? `本機檔：${matchedFile}` : entry.sampleTitle}
                        </small>
                      )}
                    </div>
                    <select
                      className="form-select batch-prefix-person-select"
                      value={entry.person || ''}
                      disabled={disabled}
                      aria-label={`前綴 ${entry.prefix} 對應人物`}
                      onChange={(event) => onUpsertPrefix?.(entry.prefix, event.target.value)}
                    >
                      <option value="">尚未指定人物</option>
                      {options.map((person) => (
                        <option key={person} value={person}>
                          {personLabel(person)}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={disabled}
                      aria-label={`移除前綴 ${entry.prefix}`}
                      onClick={() => onRemovePrefix?.(entry.prefix)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="batch-prefix-footer">
            {mode === 'youtube' && (
              <div className="batch-prefix-toggles">
                <label className="batch-prefix-inline-check">
                  <input
                    type="checkbox"
                    checked={syncFromVideoAssign}
                    disabled={disabled}
                    onChange={(event) => onSyncFromVideoAssignChange?.(event.target.checked)}
                  />
                  <span>指定影片卡片人物時同步記住前綴</span>
                </label>
                <label className="batch-prefix-inline-check">
                  <input
                    type="checkbox"
                    checked={autoApplyOnLoad}
                    disabled={disabled}
                    onChange={(event) => onAutoApplyOnLoadChange?.(event.target.checked)}
                  />
                  <span>讀取草稿影片後自動依前綴套用人物</span>
                </label>
              </div>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled || entries.length === 0}
              onClick={() => setClearConfirmOpen(true)}
            >
              <Trash2 size={14} aria-hidden="true" /> 開始新批次（清空前綴）
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={clearConfirmOpen}
        title="清空本批前綴對照表？"
        message={`即將清空目前 ${entries.length} 組前綴對應與 Reels 完成進度，已套用到影片或 YouTube 的內容不會受影響。清空後 6 秒內可復原。`}
        confirmText="確認清空"
        variant="destructive"
        onConfirm={handleConfirmClear}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </section>
  );
}
