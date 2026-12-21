export async function copyToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return } catch { /* The desktop webview can use the selection fallback. */ }
  }
  fallbackCopy(text)
}

function fallbackCopy(text: string) {
  const box = document.createElement('textarea')
  const original = document.activeElement
  box.value = text
  box.style.position = 'fixed'
  box.style.opacity = '0'
  const container = document.querySelector('dialog[open]') ?? document.body
  container.append(box)
  box.select()
  try {
    if (!document.execCommand('copy')) throw new Error('无法访问剪贴板。可在选区内使用系统复制快捷键。')
  } finally {
    box.remove()
    if (original instanceof HTMLElement && original.isConnected) original.focus({ preventScroll: true })
  }
}
