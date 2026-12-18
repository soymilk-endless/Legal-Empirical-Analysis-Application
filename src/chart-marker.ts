// A local photo is drawn as a small, centred circular marker. A PDF or
// SVG clip alone would still embed the whole original photograph. Paint
// only the part the reader sees and omit source paths and file metadata.
export function markerCanvas(image:HTMLImageElement) {
  const side = Math.min(image.naturalWidth,image.naturalHeight)
  if (side<1) throw new Error('无法读取图表图片。')
  const canvas = document.createElement('canvas')
  const size = Math.min(side,512)
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法读取图表图片。')
  context.beginPath()
  context.arc(size/2,size/2,size/2,0,Math.PI*2)
  context.clip()
  context.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,size,size)
  return {canvas,context,size}
}

export function markerBounds(x:number,y:number,width:number,height:number) {
  const size = Math.min(width,height)
  return {x:x+(width-size)/2,y:y+(height-size)/2,size}
}
