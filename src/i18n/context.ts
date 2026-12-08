import { createContext, useContext } from 'react'
import { en, type Lang, type Messages } from './messages'

export interface I18n {
  lang: Lang
  setLang: (lang: Lang) => void
  t: Messages
}

export const I18nContext = createContext<I18n>({ lang: 'en', setLang: () => {}, t: en })

/** 現在の言語と文言（t）を取得する */
export const useI18n = () => useContext(I18nContext)
