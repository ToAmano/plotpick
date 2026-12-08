import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { I18nContext } from './context'
import { MESSAGES, type Lang } from './messages'

const STORAGE_KEY = 'plotpick.lang'

/** 前回選んだ言語。未設定（初回）なら英語 */
function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'en' || saved === 'ja') return saved
  } catch {
    // プライベートモードなどで読めないときは既定値
  }
  return 'en'
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo(
    () => ({
      lang,
      t: MESSAGES[lang],
      setLang: (next: Lang) => {
        setLangState(next)
        try {
          localStorage.setItem(STORAGE_KEY, next)
        } catch {
          // 保存できなくても切り替え自体は効く
        }
      },
    }),
    [lang],
  )
  return <I18nContext value={value}>{children}</I18nContext>
}
