import { useEffect, useRef } from 'react'
import { chartExample } from './chart-examples'

const width = 380
const height = 186

export function ChartThumbnail({ name }: { name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const target = canvas.current
    if (!target) return
    const element = target
    let current = true

    async function draw() {
      const paint = await chartExample(name)
      if (!current) return
      const ctx = element.getContext('2d')
      if (ctx) paint(ctx, width, height)
    }

    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      void draw()
    }, { rootMargin: '220px' })
    observer.observe(element)
    return () => { current = false; observer.disconnect() }
  }, [name])

  return <canvas ref={canvas} className="chart-thumbnail" width={width} height={height} aria-hidden="true" />
}
