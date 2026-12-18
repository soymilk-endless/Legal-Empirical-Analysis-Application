import { zlibSync } from 'fflate'
import { pdfTextLayer, type PdfLine } from './pdf-text-layer'

type RasterPage = { lines?: PdfLine[]; pixels: Uint8Array<ArrayBuffer>; imageWidth: number; imageHeight: number; width: number; height: number }

export function rasterPage(image: ImageData, width: number, height: number, lines?: PdfLine[]): RasterPage {
  const rgb = new Uint8Array(image.width * image.height * 3)
  for (let i = 0, j = 0; i < image.data.length; i += 4, j += 3) {
    if (image.data[i + 3] === 255) {
      rgb[j] = image.data[i]
      rgb[j + 1] = image.data[i + 1]
      rgb[j + 2] = image.data[i + 2]
      continue
    }
    const opacity = image.data[i + 3] / 255
    for (let channel = 0; channel < 3; channel++) {
      rgb[j + channel] = Math.round(image.data[i + channel] * opacity + 255 * (1 - opacity))
    }
  }
  return { lines, pixels: new Uint8Array(zlibSync(rgb, { level: 3 })), imageWidth: image.width, imageHeight: image.height, width, height }
}

export function rasterPdf(pages: RasterPage[]) {
  const encoder = new TextEncoder()
  const parts: Uint8Array<ArrayBuffer>[] = []
  const offsets: number[] = [0]
  let length = 0
  function append(value: string | Uint8Array<ArrayBuffer>) {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value
    parts.push(bytes)
    length += bytes.length
  }
  function object(value: string, stream?: Uint8Array<ArrayBuffer>) {
    offsets.push(length)
    append(`${offsets.length - 1} 0 obj\n${value}`)
    if (stream) {
      append('\nstream\n')
      append(stream)
      append('\nendstream')
    }
    append('\nendobj\n')
  }
  append('%PDF-1.4\n')
  append(new Uint8Array([37, 226, 227, 207, 211, 10]))
  object('<< /Type /Catalog /Pages 2 0 R >>')
  const kids = pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ')
  object(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)
  const layer = pdfTextLayer(3 + pages.length * 3)
  for (const [index, page] of pages.entries()) {
    const id = 3 + index * 3
    const width = page.width.toFixed(3), height = page.height.toFixed(3)
    const content = encoder.encode(`q\n${width} 0 0 ${height} 0 0 cm\n/PageImage Do\nQ\n` + layer.content(page.lines ?? [], page.height))
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << ${layer.resources()} /XObject << /PageImage ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`)
    object(`<< /Type /XObject /Subtype /Image /Width ${page.imageWidth} /Height ${page.imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${page.pixels.length} >>`, page.pixels)
    object(`<< /Length ${content.length} >>`, content)
  }
  layer.write(object)
  const xref = length
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
    offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}

export function chartPdf(image: ImageData, width: number, height: number) {
  return rasterPdf([rasterPage(image, width * .75, height * .75)])
}
