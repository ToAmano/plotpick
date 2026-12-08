import { useI18n } from '../i18n/context'

export type ErrorBarMode = 'off' | 'y' | 'x' | 'both'

/** 誤差棒を読むか（読むならどの向きか）。散布図・形で探すマーカーの抽出で使う */
export function ErrorBarSelect({ value, onChange }: { value: ErrorBarMode; onChange: (v: ErrorBarMode) => void }) {
  const { t } = useI18n()
  return (
    <label className="field">
      <span className="field-label">{t.errorBars}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value as ErrorBarMode)} title={t.errorBarsTitle}>
        {(['off', 'y', 'x', 'both'] as const).map((m) => (
          <option key={m} value={m}>
            {t.errorBarModes[m]}
          </option>
        ))}
      </select>
    </label>
  )
}
