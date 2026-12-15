import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { CLOCK_RANGES } from '../../clock/clockGeometry';
import { useSettingsStore } from './settingsStore';
import { FONT_FAMILY_OPTIONS, FONT_SIZE_PX_MIN, FONT_SIZE_PX_MAX } from '../../design/fontOptions';

/** Chat text size steps, percent of the default. */
const CHAT_TEXT_SIZES = [
  { label: 'small', pct: 90 },
  { label: 'default', pct: 100 },
  { label: 'large', pct: 115 },
  { label: 'larger', pct: 130 },
];

const selectClassName =
  'border border-border bg-bg px-2 py-1 text-fg-prominent outline-none transition-colors duration-panel ease-panel focus:border-border-strong';

/** One-time consent to put Auxin's tools in agy's own config (src-tauri/src/commands/agy_mcp.rs). */
function AgyToolsSetting() {
  const [status, setStatus] = useState<'off' | 'on' | 'busy' | string>('off');
  useEffect(() => {
    invoke<boolean>('agy_mcp_connected').then((isOn) => setStatus(isOn ? 'on' : 'off'), () => setStatus('off'));
  }, []);
  const connect = () => {
    setStatus('busy');
    invoke('agy_mcp_connect').then(() => setStatus('on'), (error: unknown) => setStatus(`failed: ${String(error)}`));
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-fg-muted">agy tools</span>
      {status === 'on' ? (
        <span className="text-fg-prominent">connected (new agy chats)</span>
      ) : (
        <>
          <button type="button" disabled={status === 'busy'} onClick={connect} className={`${selectClassName} text-left`}>
            {status === 'busy' ? 'connecting…' : 'connect agy'}
          </button>
          <span className="text-fg-faint" style={{ fontSize: 'var(--font-size-xs)' }}>
            {status.startsWith('failed') ? status : 'Adds an "auxin" server to ~/.gemini/config/mcp_config.json (agy has no per-chat option).'}
          </span>
        </>
      )}
    </div>
  );
}

export function SettingsPanel() {
  const { fontFamilyId, fontSizePx, userName, clockRange, chatTextScalePct, setFontFamily, setFontSize, setUserName, setClockRange, setChatTextScale } =
    useSettingsStore();

  return (
    <div
      className="flex w-48 flex-col gap-2 border border-border bg-bg p-3"
      style={{ fontSize: 'var(--font-size-sm)' }}
    >
      <span className="text-fg-faint tracking-label uppercase" style={{ fontSize: 'var(--font-size-xs)' }}>
        [settings]
      </span>

      <label className="flex flex-col gap-1">
        <span className="text-fg-muted">name</span>
        <input
          type="text"
          defaultValue={userName}
          onBlur={(event) => void setUserName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          placeholder="your name"
          className={selectClassName}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-fg-muted">font</span>
        <select
          value={fontFamilyId}
          onChange={(event) => void setFontFamily(event.target.value)}
          className={selectClassName}
        >
          {FONT_FAMILY_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-fg-muted">size (px)</span>
        <input
          type="number"
          min={FONT_SIZE_PX_MIN}
          max={FONT_SIZE_PX_MAX}
          value={fontSizePx}
          onChange={(event) => {
            const parsed = Number(event.target.value);
            if (!Number.isNaN(parsed)) void setFontSize(parsed);
          }}
          className={selectClassName}
        />
      </label>

      <div className="flex flex-col gap-1">
        <span className="text-fg-muted">AI chat text size</span>
        <div className="flex border border-border">
          {CHAT_TEXT_SIZES.map(({ label, pct }) => (
            <button
              key={pct}
              type="button"
              aria-pressed={pct === chatTextScalePct}
              onClick={() => void setChatTextScale(pct)}
              className={`flex-1 px-1 py-1 transition-colors duration-panel ease-panel ${
                pct === chatTextScalePct ? 'bg-border-subtle text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-fg-muted">timeline range</span>
        <div className="flex border border-border">
          {CLOCK_RANGES.map((range) => (
            <button
              key={range}
              type="button"
              aria-pressed={range === clockRange}
              onClick={() => void setClockRange(range)}
              className={`flex-1 px-1 py-1 transition-colors duration-panel ease-panel ${
                range === clockRange ? 'bg-border-subtle text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'
              }`}
            >
              {range}
            </button>
          ))}
        </div>
      </div>

      <AgyToolsSetting />
    </div>
  );
}
