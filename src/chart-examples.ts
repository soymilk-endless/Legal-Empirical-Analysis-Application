import type { ChartPainter } from './chart-drawing'
import { advancedTemplates } from './chart-templates'
import { chartTypes } from './chart-data'

export async function chartExample(name: string): Promise<ChartPainter> {
  const family: string | undefined = advancedTemplates[name]?.family ??
    chartTypes.find(type => type.label === name)?.id
  return (context, width, height) => {
    context.save()
    const x = (value: number) => value * width / 100
    const y = (value: number) => value * height / 100
    context.strokeStyle = '#cfc5b5'
    context.fillStyle = '#f6f2ea'
    context.lineWidth = .6
    context.fillRect(x(12), y(12), x(76), y(70))
    context.strokeRect(x(12), y(12), x(76), y(70))
    context.strokeStyle = '#ad8a44'
    context.lineWidth = 1.5
    if (family === 'pie' || family === 'parts' || family === 'radar') {
      context.beginPath()
      context.arc(x(50), y(47), y(24), 0, Math.PI * 2)
      context.moveTo(x(50), y(21))
      context.lineTo(x(50), y(47))
      context.lineTo(x(69), y(54))
      context.stroke()
    } else if (family === 'flow' || family === 'network') {
      context.strokeRect(x(20), y(24), x(12), y(47))
      context.strokeRect(x(66), y(24), x(12), y(47))
      context.beginPath()
      context.moveTo(x(32), y(40))
      context.bezierCurveTo(x(50), y(40), x(50), y(59), x(66), y(59))
      context.stroke()
    } else {
      context.beginPath()
      context.moveTo(x(20), y(21))
      context.lineTo(x(20), y(72))
      context.lineTo(x(79), y(72))
      context.stroke()
    }
    context.restore()
  }
}
