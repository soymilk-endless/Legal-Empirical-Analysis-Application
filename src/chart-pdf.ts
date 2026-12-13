import { zlibSync } from 'fflate'

export function chartPdf(image: ImageData, width: number, height: number) {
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
    const id = offsets.length
    offsets.push(length)
    append(`${id} 0 obj\n${value}`)
    if (stream) {
      append('\nstream\n')
      append(stream)
      append('\nendstream')
    }
    append('\nendobj\n')
  }
  append('%PDF-1.4\n')
  append(new Uint8Array([37, 226, 227, 207, 211, 10]))

  const points = (cssPixels: number) => (cssPixels * .75).toFixed(3)
  const pageWidth = points(width), pageHeight = points(height)
  const rgb = new Uint8Array(image.width * image.height * 3)
  for (let i = 0, j = 0; i < image.data.length; i += 4, j += 3) {
    const opacity = image.data[i+3] / 255
    for (let channel = 0; channel < 3; channel++) rgb[j+channel] =
      Math.round(image.data[i+channel] * opacity + 255 * (1 - opacity))
  }
  const compressed = new Uint8Array(zlibSync(rgb, { level: 3 }))
  const content = encoder.encode(`q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Chart Do\nQ\n`)
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Chart 4 0 R >> >> /Contents 5 0 R >>`)
  object(`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>`, compressed)
  object(`<< /Length ${content.length} >>`, content)

  const xref = length
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
    offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}
