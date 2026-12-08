/**
 * プラットフォーム抽象化レイヤー
 *
 * ファイル保存・クリップボードなど、Web と Mac アプリ（Tauri）で
 * 実装が変わる処理はすべてここを経由する。
 * Tauri 化するときは tauri.ts を追加して、下の `platform` を差し替えるだけで済む。
 */

export interface Platform {
  /** テキストファイルを保存する（Web: ダウンロード / Tauri: 保存ダイアログ） */
  saveTextFile(suggestedName: string, content: string, mime?: string): Promise<void>
  /** クリップボードにテキストをコピーする */
  copyText(text: string): Promise<void>
}

import { webPlatform } from './web'

export const platform: Platform = webPlatform
