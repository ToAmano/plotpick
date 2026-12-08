import type { Platform } from './index'

export const webPlatform: Platform = {
  async saveTextFile(suggestedName, content, mime = 'text/plain') {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = suggestedName
    a.click()
    URL.revokeObjectURL(url)
  },

  async copyText(text) {
    await navigator.clipboard.writeText(text)
  },
}
