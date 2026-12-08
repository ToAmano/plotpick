import type { ReactNode } from 'react'
import type { Pixel } from '@plotpick/core'
import { useI18n } from '../i18n/context'

export type ShapeKind = 'markers' | 'line'

interface Props {
  kind: ShapeKind
  onKindChange: (k: ShapeKind) => void
  /** マーカー: お手本を選ぶ / 線: 線をクリックしてたどる、のどちらかの待ち状態 */
  picking: boolean
  onTogglePicking: () => void
  regionControls: ReactNode
  onExtract: () => void

  // --- マーカー ---
  /** 選んだお手本（プレビュー表示用） */
  sample: { src: string; imageWidth: number; center: Pixel; radius: number } | null
  threshold: number
  onThresholdChange: (v: number) => void
  /** 見つかった候補の数 */
  matchCount: number | null
  /** 誤差棒の設定 */
  errorBarControls?: ReactNode

  // --- 線 ---
  /** たどった区間の数と、抽出される点の数 */
  traced: { segments: number; points: number }
  spacing: number
  onSpacingChange: (v: number) => void
  onClearTraces: () => void
}

const PREVIEW = 76

/** 形で探すモード（1 色の図向け）の設定パネル */
export function ShapeExtractPanel(props: Props) {
  const { kind, onKindChange, regionControls } = props
  const { t } = useI18n()
  return (
    <div className="auto-panel">
      <div className="field">
        <span className="field-label">{t.findWhat}</span>
        <div className="segmented small">
          <button className={kind === 'markers' ? 'active' : ''} onClick={() => onKindChange('markers')}>
            {t.kindMarkers}
          </button>
          <button className={kind === 'line' ? 'active' : ''} onClick={() => onKindChange('line')}>
            {t.kindLine}
          </button>
        </div>
      </div>

      {kind === 'markers' ? <MarkerSection {...props} /> : <LineSection {...props} />}

      {kind === 'markers' && props.errorBarControls}

      {regionControls}

      <ExtractButton {...props} />
    </div>
  )
}

function MarkerSection({ picking, onTogglePicking, sample, threshold, onThresholdChange, matchCount }: Props) {
  // お手本の周囲（半径 + 余白）がプレビュー枠に収まる倍率
  const { t } = useI18n()
  const zoom = sample ? PREVIEW / (2 * (sample.radius + 8)) : 1
  return (
    <>
      <p className="hint small">
        {t.markerHint}
      </p>

      <div className="field">
        <span className="field-label">{t.sampleMarker}</span>
        <div className="color-row">
          <button className={picking ? 'btn primary' : 'btn'} onClick={onTogglePicking}>
            {picking ? t.clickMarker : sample ? t.repick : t.pickSample}
          </button>
          {sample && (
            <div
              className="sample-preview"
              style={{
                width: PREVIEW,
                height: PREVIEW,
                backgroundImage: `url(${sample.src})`,
                backgroundSize: `${sample.imageWidth * zoom}px auto`,
                backgroundPosition: `${-sample.center.x * zoom + PREVIEW / 2}px ${-sample.center.y * zoom + PREVIEW / 2}px`,
              }}
              title={t.sampleTitle}
            >
              <svg viewBox={`0 0 ${PREVIEW} ${PREVIEW}`}>
                <circle cx={PREVIEW / 2} cy={PREVIEW / 2} r={sample.radius * zoom} />
              </svg>
            </div>
          )}
        </div>
      </div>

      <label className="field">
        <span className="field-label">
          {t.threshold}
          <span className="value">{threshold.toFixed(2)}</span>
        </span>
        <input
          type="range"
          min={0.5}
          max={0.98}
          step={0.01}
          value={threshold}
          onChange={(e) => onThresholdChange(Number(e.target.value))}
        />
      </label>

      <p className="hint small">
        {matchCount === null ? (
          t.sampleHintEmpty
        ) : (
          t.candidates(matchCount)
        )}
      </p>
    </>
  )
}

function LineSection({ picking, onTogglePicking, traced, spacing, onSpacingChange, onClearTraces }: Props) {
  const { t } = useI18n()
  return (
    <>
      <p className="hint small">
        {t.traceHint}
      </p>

      <div className="field">
        <span className="field-label">
          {t.tracedLine}
          {traced.segments > 0 && <span className="value">{t.segments(traced.segments)}</span>}
        </span>
        <div className="color-row">
          <button className={picking ? 'btn primary' : 'btn'} onClick={onTogglePicking}>
            {picking ? t.clickLineActive : traced.segments ? t.addSegment : t.clickLine}
          </button>
          {traced.segments > 0 && (
            <button className="btn ghost" onClick={onClearTraces}>
              {t.clear}
            </button>
          )}
        </div>
      </div>

      <label className="field">
        <span className="field-label">
          {t.traceSpacing} <span className="value">{spacing}px</span>
        </span>
        <input type="range" min={2} max={60} value={spacing} onChange={(e) => onSpacingChange(Number(e.target.value))} />
      </label>

      <p className="hint small">
        {traced.segments === 0 ? (
          t.tracedHint
        ) : (
          t.pointsToExtract(traced.points)
        )}
      </p>
    </>
  )
}

function ExtractButton({ kind, matchCount, traced, onExtract }: Props) {
  const { t } = useI18n()
  const ready = kind === 'markers' ? !!matchCount : traced.points > 0
  return (
    <button className="btn primary block" disabled={!ready} onClick={onExtract}>
      {t.extract}
    </button>
  )
}
