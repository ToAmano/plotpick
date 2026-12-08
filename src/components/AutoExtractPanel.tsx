import type { ReactNode } from 'react'
import { hexToRgb, rgbToHex, type BarOrientation, type RGB } from '@plotpick/core'
import { useI18n } from '../i18n/context'

export type ExtractKind = 'line' | 'points' | 'bars'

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
  /** 棒グラフ: 縦棒か横棒か */
  barOrientation: BarOrientation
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
  /** 誤差棒の設定（散布図のときだけ表示） */
  errorBarControls?: ReactNode
  matchCount: number | null
  /** 散布図・棒グラフで検出されるマーカー・棒の数（プレビュー） */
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
  errorBarControls,
  matchCount,
  markerCount,
  onExtract,
}: Props) {
  const set = (patch: Partial<AutoExtractSettings>) => onChange({ ...settings, ...patch })
  const isLine = settings.kind === 'line'
  const isBars = settings.kind === 'bars'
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
          <button className={settings.kind === 'points' ? 'active' : ''} onClick={() => set({ kind: 'points', kindAuto: false })}>
            {t.kindScatter}
          </button>
          <button className={isBars ? 'active' : ''} onClick={() => set({ kind: 'bars', kindAuto: false })}>
            {t.kindBars}
          </button>
        </div>
      </div>

      <div className="field">
        <span className="field-label">{isLine ? t.lineColor : isBars ? t.barColor : t.markerColor}</span>
        <div className="color-row">
          <button className={picking ? 'btn primary' : 'btn'} onClick={onTogglePicking}>
            {picking ? t.clickOnImage(settings.kind) : t.eyedropper}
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

      {isBars ? (
        <div className="field">
          <span className="field-label">{t.barOrientation}</span>
          <div className="segmented small">
            <button
              className={settings.barOrientation === 'vertical' ? 'active' : ''}
              onClick={() => set({ barOrientation: 'vertical' })}
            >
              {t.barVertical}
            </button>
            <button
              className={settings.barOrientation === 'horizontal' ? 'active' : ''}
              onClick={() => set({ barOrientation: 'horizontal' })}
            >
              {t.barHorizontal}
            </button>
          </div>
        </div>
      ) : isLine ? (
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

      {settings.kind === 'points' && errorBarControls}

      {regionControls}

      <p className="hint small">
        {matchCount === null ? (
          t.pickColorPrompt(settings.kind)
        ) : (
          <>
            {t.matchedPixels(matchCount.toLocaleString())}
            {!isLine && markerCount !== null && (isBars ? t.barCandidates(markerCount) : t.markerCandidates(markerCount))}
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
