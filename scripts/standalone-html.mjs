import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

const directory = '.standalone'
const files = Object.create(null)
const mime = { '.bcmap': 'application/octet-stream', '.png': 'image/png', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
const escapeScript = text => text.replace(/<\/script/giu, '<\\/script')
let html = await readFile(join(directory, 'index.html'), 'utf8')
const module = /<script\s+type="module"[^>]+src="([^"]+)"[^>]*><\/script>/u.exec(html)
if (!module) throw new Error('找不到网页版入口。')
const entry = basename(module[1])
for (const folder of ['assets', 'templates']) {
  for (const file of await readdir(join(directory, folder))) {
    const type = mime[extname(file)]
    if (!type || file === entry) continue
    const path = join(folder, file)
    files[folder === 'assets' ? file : path] = [type, (await readFile(join(directory, path))).toString('base64')]
  }
}
let code = await readFile(join(directory, 'assets', entry), 'utf8')
code = code.replace(/new URL\("([^"]+)",\s*import\.meta\.url\)/gu, (expression, path) => {
  const name = basename(path)
  return Object.hasOwn(files, name) ? `new URL(globalThis.workbenchFiles[${JSON.stringify(name)}])` : expression
})
const bootstrap = `
  globalThis.workbenchFiles = Object.fromEntries(Object.entries(${JSON.stringify(files)}).map(([name, [type, text]]) => {
    const raw = atob(text)
    const data = Uint8Array.from(raw, byte => byte.charCodeAt(0))
    return [name, URL.createObjectURL(new Blob([data], { type }))]
  }))
`
html = html.replace(module[0], () => `<script>${bootstrap}</script><script type="module">${escapeScript(code)}</script>`)
const assets = Array.from(html.matchAll(/<link rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/gu))
for (const [tag, cssPath] of assets) {
  const style = await readFile(join(directory, 'assets', basename(cssPath)), 'utf8')
  html = html.replace(tag, () => `<style>${style}</style>`)
}
const logo = (await readFile(join(directory, 'workbench.png'))).toString('base64')
html = html.replaceAll('./workbench.png', 'data:image/png;base64,' + logo)
await mkdir('release', { recursive: true })
await writeFile('release/Legal-Empirical-Analysis.html', html)
