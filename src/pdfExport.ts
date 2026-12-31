import { PDFDocument, PDFName, PDFDict, degrees, PDFHexString, PDFArray } from 'pdf-lib'
import { notesAt, type Book, type Note } from '../electron/model'
import type { DocumentView } from './pdf'
import type { PageViewport } from 'pdfjs-dist'

function rectangle(view:PageViewport,[x,y,a,b]:number[]) {
  return [...view.convertToViewportPoint(x,y),...view.convertToViewportPoint(a,b)]
}

function sensitive(doc:PDFDocument) {
  return doc.catalog.has(PDFName.of('AcroForm')) || doc.catalog.has(PDFName.of('Perms')) ||
    doc.context.enumerateIndirectObjects().some(([,o])=>o instanceof PDFDict &&
      (o.has(PDFName.of('ByteRange')) || o.get(PDFName.of('FT'))===PDFName.of('Sig') ||
        o.get(PDFName.of('Type'))===PDFName.of('Sig')))
}

async function draw(ctx:CanvasRenderingContext2D, view:PageViewport, n:Note) {
  ctx.save()
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.strokeStyle=ctx.fillStyle=n.color
  if(n.ink) {
    const {points,width}=n.ink
    ctx.lineWidth=width*view.userUnit
    const [x,y]=view.convertToViewportPoint(...points[0])
    ctx.beginPath()
    if(points.length===1) {
      ctx.arc(x,y,ctx.lineWidth/2,0,Math.PI*2)
      ctx.fill()
    } else {
      ctx.moveTo(x,y)
      for(const p of points) {
        const [a,b]=view.convertToViewportPoint(...p)
        ctx.lineTo(a,b)
      }
      ctx.stroke()
    }
  } else for (const r of n.rects) {
    const [a,b,c,d]=rectangle(view,r)
    const x=Math.min(a,c),y=Math.min(b,d),w=Math.abs(c-a),h=Math.abs(d-b)
    if(n.kind==='box') {
      if(n.image) {
        const img=new Image()
        img.src=n.image
        await img.decode()
        ctx.drawImage(img,x,y,w,h)
      }
      ctx.lineWidth=1.6
      ctx.strokeRect(x,y,w,h)
    } else if(n.kind==='highlight'||n.kind==='note'){
      ctx.fillStyle=n.color+'70'
      ctx.fillRect(x,y,w,h)
      if(n.kind==='note'){ctx.fillStyle=n.color;ctx.fillRect(x,y+h-1.4,w,1.4)}
    } else if(n.kind==='wave'){
      ctx.beginPath()
      for(let k=0;k<=w;k+=.5)ctx.lineTo(x+k,y+h-1.6+Math.sin(k*1.1)*1.2)
      ctx.stroke()
    } else ctx.fillRect(x,y+(n.kind==='strike'?h/2:h)-1,w,1.25)
  }
  ctx.restore()
}

// 把 Markdown 原文排在标注旁。很长的正文另附到 PDF 原生文本注释，避免静默截断。
function comment(ctx:CanvasRenderingContext2D,view:PageViewport,n:Note,occupied:number[]) {
  const [a,b,c,d]=rectangle(view,n.rects[0])
  const width=Math.min(240,view.width-12)
  // 右侧为阅读器绘制的原生注释图标留空。图标和正文均按屏幕方向排版。
  const textWidth=Math.max(1,width-48)
  ctx.font='10px "Microsoft YaHei", sans-serif'
  const lines:string[]=[]
  let line=''
  for(const ch of n.body.replace(/\r/g,'')){
    if(ch==='\n'||ctx.measureText(line+ch).width>textWidth){
      lines.push(line)
      line=''
      if(lines.length>=7) break
    }
    if(ch!=='\n')line+=ch
  }
  if(lines.length===7)lines.push('… 完整内容见 PDF 批注')
  else lines.push(line)
  const h=lines.length*14+10
  const x=Math.min(Math.max(5,Math.min(a,c)),view.width-width-5)
  let y=Math.max(b,d)+4
  if(y+h>view.height)y=Math.max(2,Math.min(b,d)-h-4)
  for(let i=0;i<occupied.length;i+=2) {
    if(y+h>occupied[i] && y<occupied[i+1]) y=occupied[i+1]+3
  }
  y=Math.max(0,Math.min(y,view.height-h))
  occupied.push(y,y+h)
  ctx.fillStyle='#fffdf2ed'
  ctx.fillRect(x,y,width,h)
  ctx.fillStyle=n.color
  ctx.fillRect(x,y,3,h)
  ctx.fillStyle='#20343d'
  lines.forEach((l,i)=>ctx.fillText(l,x+8,y+14+14*i,textWidth))
  const [x1,y1]=view.convertToPdfPoint(x+width-28,y+2)
  const [x2,y2]=view.convertToPdfPoint(x+width-8,y+22)
  return [Math.min(x1,x2),Math.min(y1,y2),Math.max(x1,x2),Math.max(y1,y2)]
}

export async function annotatedPdf(doc:DocumentView,book:Book,confirm:()=>Promise<boolean>) {
  const data=await doc.pdf.getData()
  const out=await PDFDocument.load(data,{updateMetadata:false}).catch(e=>{
    if(e instanceof Error && e.name==='EncryptedPDFError' || /encrypted/i.test(String(e)))
      throw Error('此 PDF 已加密，无法直接写入。请使用有权限的未加密版本，或导出 HTML 笔记。')
    throw Error('原文档结构不支持写入，请导出 HTML 笔记')
  })
  if(sensitive(out) && !await confirm()) return
  for (const page of doc.pages) {
    const notes=notesAt(book.notes,page.pageNumber)
    if(!notes.length) continue
    const target=out.getPage(page.pageNumber-1)
    const view=page.getViewport({scale:1})
    const {width,height,userUnit}=view
    const scale=Math.min(2.5,Math.sqrt(12e6/(width*height)),8192/Math.max(width,height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.ceil(width*scale)
    canvas.height=Math.ceil(height*scale)
    const ctx=canvas.getContext('2d')!
    ctx.scale(canvas.width/width,canvas.height/height)
    for(const n of notes) await draw(ctx,view,n)
    const occupied:number[]=[]
    for(const n of notes) if(n.body.trim() && (!n.segments||n.segments[0].page===page.pageNumber)) {
      const rect=comment(ctx,view,n,occupied)
      const ann=out.context.obj({Type:'Annot',Subtype:'Text',Rect:rect,
        Contents:PDFHexString.fromText(n.body),Name:'Comment',Open:false})
      const annots=target.node.lookupMaybe(PDFName.of('Annots'),PDFArray) ?? out.context.obj([])
      annots.push(out.context.register(ann))
      target.node.set(PDFName.of('Annots'),annots)
    }
    const png=await out.embedPng(canvas.toDataURL('image/png'))
    const [x,y]=view.convertToPdfPoint(0,height)
    target.drawImage(png,{x,y,width:width/userUnit,height:height/userUnit,rotate:degrees(view.rotation)})
    canvas.width=canvas.height=0
  }
  return out.save({updateFieldAppearances:false})
}
