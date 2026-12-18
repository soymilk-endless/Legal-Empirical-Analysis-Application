import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

const directory = '.standalone'
const files = Object.create(null)
const workers = Object.create(null)
const mime = {
  '.bcmap': 'application/octet-stream', '.png': 'image/png', '.mjs': 'text/javascript', '.woff': 'font/woff',
  '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const escapeScript = text => text.replace(/<\/script/giu, '<\\/script')
let html = await readFile(join(directory, 'index.html'), 'utf8')
const module = /<script\s+type="module"[^>]+src="([^"]+)"[^>]*><\/script>/u.exec(html)
if (!module) throw new Error('找不到网页版入口。')
const entry = basename(module[1])
for (const folder of ['assets', 'templates']) {
  for (const file of await readdir(join(directory, folder))) {
    const ext = extname(file)
    if (file === entry || ext === '.css') continue
    const path = join(directory, folder, file)
    if (ext === '.js') {
      workers[file] = await readFile(path, 'utf8')
      continue
    }
    if (!mime[ext]) throw new Error('未处理的离线资源 ' + file)
    const key = folder === 'assets' ? file : 'templates/' + file
    files[key] = [mime[ext], (await readFile(path)).toString('base64')]
  }
}

// Resolve Vite's relative URLs before the scripts become blob: URLs.
// The export worker needs the same two font objects as the main document.
function embed(code, inWorker = false) {
  return code.replace(/new URL\("([^"]+)",\s*(?:import\.meta\.url|self\.location\.href)\)/gu, (expression, path) => {
    if (/^[a-z]+:/iu.test(path)) return expression
    const name = decodeURIComponent(basename(path))
    if (!Object.hasOwn(files, name) && (inWorker || !Object.hasOwn(workers, name))) {
      throw new Error('离线资源缺失 ' + name)
    }
    return 'new URL(globalThis.workbenchFiles[' + JSON.stringify(name) + '])'
  })
}
for (const name of Object.keys(workers)) workers[name] = embed(workers[name], true)
const code = embed(await readFile(join(directory, 'assets', entry), 'utf8'))

function bootstrap(files, workers) {
  function bytes(text) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text)
    const raw = atob(text)
    const buffer = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) buffer[i] = raw.charCodeAt(i)
    return buffer
  }
  const urls = Object.create(null)
  const fonts = Object.create(null)
  for (const [key, [type, text]] of Object.entries(files)) {
    const blob = new Blob([bytes(text)], { type })
    if (type === 'font/woff') fonts[key] = blob
    urls[key] = URL.createObjectURL(blob)
  }
  for (const [key, source] of Object.entries(workers)) {
    urls[key] = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  }
  globalThis.workbenchFonts = fonts
  globalThis.workbenchFiles = urls
}
const script = '(' + bootstrap.toString() + ')(' + JSON.stringify(files) + ',' + JSON.stringify(workers) + ')'
const license = await readFile(join(directory,'Report-fonts.txt'),'utf8')
html = html.replace(module[0], () =>
  '<script type="text/plain" id="report-font-license">' + escapeScript(license) + '</script>' +
  '<script type="module">' + escapeScript(script) + ';\n' + escapeScript(code) + '</script>')
for (const [tag, cssPath] of html.matchAll(/<link rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/gu)) {
  const style = await readFile(join(directory, 'assets', basename(cssPath)), 'utf8')
  if (/url\(["']?(?!["']?data:)[^"')]/iu.test(style)) throw new Error('样式包含外部资源。')
  html = html.replace(tag, () => '<style>' + style + '</style>')
}
const logo = (await readFile(join(directory, 'workbench.png'))).toString('base64')
html = html.replaceAll('./workbench.png', 'data:image/png;base64,' + logo).replace('href="./"', 'href=""')
await mkdir('release', { recursive: true })
await writeFile('release/Legal-Empirical-Analysis.html', html)
console.log('保存单文件 HTML，内含 ' + Object.keys(files).length + ' 个资源和 ' + Object.keys(workers).length + ' 个工作线程。')
