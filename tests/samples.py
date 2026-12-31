"""一次性生成无个人数据的验收文档，仅写入本地测试目录。"""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys

desktop = len(sys.argv) == 3 and sys.argv[1] == '--desktop'
root = Path(sys.argv[2]) if desktop else Path('.test-data')
root.mkdir(exist_ok=True)
with ZipFile(root/'coast.epub','w') as z:
    z.writestr('mimetype','application/epub+zip')
    z.writestr('META-INF/container.xml','''<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>''')
    z.writestr('book.opf','''<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uuid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>海岸观察手记</dc:title><dc:identifier id="uuid">demo</dc:identifier><dc:language>zh-CN</dc:language></metadata><manifest><item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="two.xhtml" media-type="application/xhtml+xml"/><item id="style" href="book.css" media-type="text/css"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>''')
    if desktop:
        (root/'cover.png').write_bytes(Path('public/folia.png').read_bytes())
    else:
        from PIL import Image, ImageDraw
        cover=Image.new('RGB',(300,420),'#08534e')
        dc=ImageDraw.Draw(cover)
        dc.ellipse((80,120,220,260),fill='#ffda84')
        for i,col in enumerate(['#abdcca','#63b6a4','#178476','#145264']):
            dc.ellipse((-180+i*50,215+i*34,500+i*50,600),fill=col)
        dc.text((30,45),'THE COAST',font_size=36)
        cover.save(root/'cover.png')
    z.write(root/'cover.png','cover.png',compress_type=ZIP_DEFLATED)
    z.writestr('book.css','h1 { color:#994830; letter-spacing:2px } .intro {font-weight:bold; color:#156950 } .bad { position:fixed; background-image:url(https://example.invalid/never) }')
    for num,head,txt in [('one','风与海岸','站在海边，最先告诉我们方向的是风。白天，陆地升温比海洋快，近地层的空气从海上吹向陆地。'),('two','潮汐时刻表','石块之间有细小的潮池。观察潮位和风向，记录涨潮与退潮的时间。')]:
        z.writestr(num+'.xhtml',f'''<html xmlns="http://www.w3.org/1999/xhtml"><head><title>{head}</title><link rel="stylesheet" href="book.css"/><style>h2 {{color:#53769a}}</style></head><body><h1>{head}</h1><p class="intro bad">{txt}</p><p>一把指南针，一张方格纸，就能开始观察海陆风。把日期、温度、云量和风向依次写下来，隔一小时再记录一次。</p><h2>观察练习</h2><p>今天的练习是记录风向。把风吹来的方向标在纸上，看看它与岸线的夹角如何变化。</p><p style="font-style:italic">沿海岸线行走时，留意脚边的贝壳。</p><img src="cover.png" alt="海上日出"/></body></html>''')
if desktop:
    # 复用与密码测试相同的 pypdf，在 pdf-lib 生成的文字页上添加目录和链接。
    from pypdf import PdfReader, PdfWriter
    from pypdf.annotations import Link
    reader = PdfReader(root/'study.pdf')
    writer = PdfWriter()
    for idx in range(3):
        writer.add_page(reader.pages[idx])
        writer.add_outline_item(f'Chapter {idx + 1}', idx)
    writer.add_annotation(0, Link(rect=(42, 320, 101, 370), target_page_index=1))
    writer.pages[1].rotate(90)
    writer.pages[2].cropbox.lower_left = (10, 70)
    writer.pages[2].cropbox.upper_right = (510, 770)
    writer.pages[2].rotate(270)
    writer.write(root/'rotation.pdf')
    sys.exit(0)

import pymupdf as pdf
doc=pdf.open()
for i,title in enumerate(['网络分层与协议','数据的封装与传输','地址与路由']):
    p=doc.new_page(width=540,height=780)
    def text(x,y,label,sz=12,col=(.13,.25,.34)):
        p.insert_text((x,y),label,fontsize=sz,fontname='china-s',color=col)
    green=(.03,.44,.38)
    p.insert_text((42,40),'FOLIA    /    NETWORK STUDIES',fontsize=10,color=green)
    p.draw_line((42,55),(498,55),color=(.78,.84,.86))
    text(42,100,'0'+str(i+1)+'   '+title,24,green)
    text(42,137,'网络通信可以拆分为一系列职责清晰的步骤。每层处理一类问题，')
    text(42,158,'并向上层提供服务。理解各层的分工，有助于判断问题出在哪里。')
    text(42,205,'1.1   从浏览器到服务器',16,green)
    text(42,237,'应用层负责组织请求和响应，传输层负责端到端的数据传送。')
    text(42,258,'网络层选择通往目的地的路径，链路层将数据交给相邻设备。')
    p.draw_rect((42,287,498,437),fill=(.94,.98,.97),color=None)
    p.insert_text((59,310),'FIG. 01     /     ENCAPSULATION',fontsize=10,color=green)
    for j,(name,code) in enumerate([('应用层','HTTP'),('传输层','TCP'),('网络层','IP'),('链路层','Ethernet')]):
        x=58+j*108
        p.draw_rect((x,328,x+92,392),color=None,fill=green if j==1 else (.97,.99,1))
        col=(1,1,1) if j==1 else (.13,.25,.34)
        text(x+24,354,name,13,col)
        p.insert_text((x+27,377),code,fontsize=11,color=col)
    text(58,420,'图 1    数据依次封装，接收端按相反顺序解封装。',10)
    text(42,490,'1.2   协议与接口',16,green)
    text(42,525,'协议约定同层实体之间交换数据的规则。接口规定相邻层如何调用服务。')
    text(42,570,'复习问题',16,green)
    text(42,604,'当一个网页无法打开时，如何区分域名解析失败和路由故障？')
doc.set_toc([[1,t,i+1] for i,t in enumerate(['网络分层与协议','数据的封装与传输','地址与路由'])])
doc[0].insert_link({'kind':pdf.LINK_GOTO,'from':pdf.Rect(45,320,100,370),'page':1,'to':pdf.Point(0,0)})
doc.save(root/'study.pdf')
scan=pdf.open()
for i in range(2):
    page=scan.new_page(width=540,height=780)
    page.insert_image(page.rect,pixmap=doc[i].get_pixmap(matrix=pdf.Matrix(2,2)))
scan.save(root/'scan.pdf')
doc[1].set_rotation(90)
doc[2].set_cropbox(pdf.Rect(10,10,510,710))
doc[2].set_rotation(270)
doc.save(root/'rotation.pdf')
widget=pdf.Widget()
widget.field_type=pdf.PDF_WIDGET_TYPE_TEXT
widget.field_name='Test'
widget.rect=pdf.Rect(43,650,212,695)
doc[0].add_widget(widget)
doc.save(root/'form.pdf')
