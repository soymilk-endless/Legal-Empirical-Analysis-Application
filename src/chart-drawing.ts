export type DrawingContext = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'globalAlpha' | 'fillStyle' | 'strokeStyle' | 'lineWidth' |
  'font' | 'textAlign' | 'measureText' | 'fillText' | 'fillRect' | 'strokeRect' | 'beginPath' |
  'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath' | 'arc' | 'rect' | 'clip' | 'fill' |
  'stroke' | 'setLineDash'> & {
    drawImage(image: HTMLImageElement, x: number, y: number, width: number, height: number): void
  }

export type ChartPainter = (context: DrawingContext, width: number, height: number) => void
