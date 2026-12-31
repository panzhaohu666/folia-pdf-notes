import { Maximize, Minus, Plus } from 'lucide-react'

interface Props {
  scale:number
  zoom(value:number):void
  fit():void
}

export function MapZoom({scale,zoom,fit}:Props) {
  return <>
    <button title="缩小导图" onClick={()=>zoom(scale/1.2)}><Minus/></button>
    <button title="恢复 100% 大小" className="map-scale" onClick={()=>zoom(1)}>{Math.round(scale*100)}%</button>
    <button title="放大导图" onClick={()=>zoom(scale*1.2)}><Plus/></button>
    <button title="适应窗口" onClick={fit}><Maximize/></button>
  </>
}
