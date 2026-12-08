import type { ReactNode } from 'react'
import { hexToRgb, rgbToHex, type RGB } from '../core/extract'
import { useI18n } from '../i18n/context'

export type ExtractKind = 'line' | 'points'

export interface AutoExtractSettings {
  kind: ExtractKind
  /** kind が色選択時の自動判定によるものか */
  kindAuto: boolean
  color: RGB | null
  tolerance: number
  /** 線: 何 px ごとに 1 点 */
  step: number
  /** 散布図: これより小さい塊はノイズとして無視（px²） */
  minArea: number
  restrictToAxes: boolean
}

interface Props {
  settings: AutoExtractSettings
  onChange: (s: AutoExtractSettings) => void
  picking: boolean
  onTogglePicking: () => void
  /** カラーピッカーで色を直接指定したとき（許容差の自動設定も行う） */
  onColorInput: (c: RGB) => void
  /** 許容差を自動で決め直す */
  onAutoTolerance: () => void
  /** 対象範囲の設定（RegionControls） */
  regionControls: ReactNode
  matchCount: number | null
  /** 散布図モードで検出されるマーカー数（プレビュー） */
  markerCount: number | null
  onExtract: () => void
}

export function AutoExtractPanel({
  settings,
  onChange,
  picking,
  onTogglePicking,
  onColorInput,
  onAutoTolerance,
  regionControls,
  matchCount,
  markerCount,
  onExtract,
}: Props) {
  const set = (patch: Partial<AutoExtractSettings>) => onChange({ ...settings, ...patch })
  const isLine = settings.kind === 'line'
  const { t } = useI18n()

  return (
    <div className="auto-panel">
      <div className="field">
        <span className="field-label">
          {t.chartType}
          {settings.kindAuto && <span className="badge">{t.autoDetected}</span>}
        </span>
        <div className="segmented small">
          <button className={isLine ? 'active' : ''} onClick={() => set({ kind: 'line', kindAuto: false })}>
            {t.kindLine}
          </button>
          <button className={!isLine ? 'active' : ''} onClick={() => set({ kind: 'points', kindAuto: false })}>
            {t.kindScatter}
          </button>
        </div>
      </div>

      <div className="field">
        <span className="field-label">{isLine ? t.lineColor : t.markerColor}</span>
        <div className="color-row">
          <button className={picking ? 'btn primary' : 'btn'} onClick={onTogglePicking}>
            {picking ? t.clickOnImage(isLine) : t.eyedropper}
          </button>
          <input
            type="color"
            value={settings.color ? rgbToHex(settings.color) : '#000000'}
            onChange={(e) => onColorInput(hexToRgb(e.target.value))}
            aria-label={t.colorInput}
          />
          {settings.color && <code className="hex">{rgbToHex(settings.color)}</code>}
        </div>
      </div>

      <label className="field">
        <span className="field-label">
          <span>
            {t.tolerance}{' '}
            <button type="button" className="link" disabled={!settings.color} onClick={onAutoTolerance}>
              {t.auto}
            </button>
          </span>
          <span className="value">{settings.tolerance}</span>
        </span>
        <input
          type="range"
          min={5}
          max={150}
          value={settings.tolerance}
          onChange={(e) => set({ tolerance: Number(e.target.value) })}
        />
      </label>

      {isLine ? (
        <label className="field">
          <span className="field-label">
            {t.pointSpacing} <span className="value">{settings.step}px</span>
          </span>
          <input
            type="range"
            min={1}
            max={40}
            value={settings.step}
            onChange={(e) => set({ step: Number(e.target.value) })}
          />
        </label>
      ) : (
        <label className="field">
          <span className="field-label">
            {t.minSize} <span className="value">{settings.minArea}px²</span>
          </span>
          <input
            type="range"
            min={1}
            max={100}
            value={settings.minArea}
            onChange={(e) => set({ minArea: Number(e.target.value) })}
          />
        </label>
      )}

      {regionControls}

      <p className="hint small">
        {matchCount === null ? (
          t.pickColorPrompt(isLine)
        ) : (
          <>
            {t.matchedPixels(matchCount.toLocaleString())}
            {!isLine && markerCount !== null && t.markerCandidates(markerCount)}
            <br />
            {t.dimmedNote}
          </>
        )}
      </p>

      <button className="btn primary block" disabled={!settings.color || !matchCount} onClick={onExtract}>
        {t.extract}
      </button>
    </div>
  )
}
