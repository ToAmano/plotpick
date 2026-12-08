import type { ReactNode } from 'react'
import type { Pixel } from '../core/calibration'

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
  return (
    <div className="auto-panel">
      <div className="field">
        <span className="field-label">探すもの</span>
        <div className="segmented small">
          <button className={kind === 'markers' ? 'active' : ''} onClick={() => onKindChange('markers')}>
            マーカー
          </button>
          <button className={kind === 'line' ? 'active' : ''} onClick={() => onKindChange('line')}>
            線
          </button>
        </div>
      </div>

      {kind === 'markers' ? <MarkerSection {...props} /> : <LineSection {...props} />}

      {regionControls}

      <ExtractButton {...props} />
    </div>
  )
}

function MarkerSection({ picking, onTogglePicking, sample, threshold, onThresholdChange, matchCount }: Props) {
  // お手本の周囲（半径 + 余白）がプレビュー枠に収まる倍率
  const zoom = sample ? PREVIEW / (2 * (sample.radius + 8)) : 1
  return (
    <>
      <p className="hint small">
        マーカーを 1 つクリックすると、同じ形のものを画像全体から探します。
        なるべく他と重なっていないマーカーを選んでください。
      </p>

      <div className="field">
        <span className="field-label">お手本のマーカー</span>
        <div className="color-row">
          <button className={picking ? 'btn primary' : 'btn'} onClick={onTogglePicking}>
            {picking ? '画像のマーカーをクリック…' : sample ? '選び直す' : 'お手本を選ぶ'}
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
              title="選んだお手本（円がマーカーとして認識した範囲）"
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
          一致度のしきい値（上げると厳しく、下げると緩く）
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
          'お手本を選ぶと、見つかった候補が画像上に点線の円で表示されます'
        ) : (
          <>
            候補 <strong>{matchCount}</strong> 個（画像上の点線の円）
          </>
        )}
      </p>
    </>
  )
}

function LineSection({ picking, onTogglePicking, traced, spacing, onSpacingChange, onClearTraces }: Props) {
  return (
    <>
      <p className="hint small">
        線の上をクリックすると、そこから左右に線をたどります。マーカーや交差点は通り抜けます。
        途中で止まったら、続きの部分をクリックすると区間を足せます。
      </p>

      <div className="field">
        <span className="field-label">
          たどった線
          {traced.segments > 0 && <span className="value">{traced.segments} 区間</span>}
        </span>
        <div className="color-row">
          <button className={picking ? 'btn primary' : 'btn'} onClick={onTogglePicking}>
            {picking ? '線をクリック…（もう一度押して終了）' : traced.segments ? '＋ 区間を足す' : '線をクリック'}
          </button>
          {traced.segments > 0 && (
            <button className="btn ghost" onClick={onClearTraces}>
              クリア
            </button>
          )}
        </div>
      </div>

      <label className="field">
        <span className="field-label">
          点の間隔（線に沿った長さ） <span className="value">{spacing}px</span>
        </span>
        <input type="range" min={2} max={60} value={spacing} onChange={(e) => onSpacingChange(Number(e.target.value))} />
      </label>

      <p className="hint small">
        {traced.segments === 0 ? (
          'たどった線は画像上にオレンジで表示されます'
        ) : (
          <>
            抽出される点 <strong>{traced.points}</strong> 個
          </>
        )}
      </p>
    </>
  )
}

function ExtractButton({ kind, matchCount, traced, onExtract }: Props) {
  const ready = kind === 'markers' ? !!matchCount : traced.points > 0
  return (
    <button className="btn primary block" disabled={!ready} onClick={onExtract}>
      抽出する
    </button>
  )
}
