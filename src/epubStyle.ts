// 在脱离活动页面的模板中匹配选择器，只给新建的正文节点复制排版属性。
// 不向阅读器挂载原始样式表，不载入外部字体、背景图片、脚本或动态规则。
const allowed = new Set(('color background-color font-family font-style font-weight font-size line-height '+
  'text-align text-indent text-decoration-line letter-spacing word-spacing white-space '+
  'margin-top margin-bottom margin-left margin-right padding-top padding-bottom padding-left padding-right '+
  'border-bottom-color border-bottom-style border-bottom-width list-style-type vertical-align').split(' '))

export function bookStyles(source:DocumentFragment,sheets:string[]) {
  const rules:{selector:string;style:CSSStyleDeclaration;rank:number}[]=[]
  for(const text of sheets) {
    const sheet=new CSSStyleSheet()
    sheet.replaceSync(text)
    for(const rule of sheet.cssRules) if(rule instanceof CSSStyleRule) {
      for(const selector of rule.selectorText.split(',')) {
        if(!/^[\w.#*>\s-]{1,180}$/.test(selector)) continue
        const rank=(selector.match(/#/g)?.length??0)*10000+(selector.match(/\./g)?.length??0)*100+
          (selector.match(/(?:^|[\s>])[a-z]/gi)?.length??0)
        rules.push({selector:selector.trim().replace(/^body\s*(?:>\s*|\s+)/i,''),style:rule.style,rank})
      }
    }
  }
  const styles=new WeakMap<Element,CSSStyleDeclaration[]>()
  for(const rule of rules.sort((a,b)=>a.rank-b.rank)) {
    // template 会略去 html、body 元素。将针对它们的基础排版作用于顶层正文。
    if(!rule.selector || rule.selector.startsWith('>')) continue
    const nodes=/^(body|html)$/i.test(rule.selector)?source.children:source.querySelectorAll(rule.selector)
    for(const element of nodes) {
      const list=styles.get(element)??[]
      list.push(rule.style)
      styles.set(element,list)
    }
  }
  return (from:Element,to:HTMLElement)=>{
    const declarations=styles.get(from)??[]
    if(from instanceof HTMLElement && from.hasAttribute('style')) declarations.push(from.style)
    for(const decl of declarations) for(const prop of decl) {
      const value=decl.getPropertyValue(prop)
      if(!allowed.has(prop)||!value||/url\s*\(|var\s*\(|image\s*\(|\\/i.test(value)) continue
      if(to.style.getPropertyPriority(prop)&&!decl.getPropertyPriority(prop)) continue
      const size=prop==='font-size' && /^[\d.]+px$/i.test(value) ? parseFloat(value)/18+'em' : value
      to.style.setProperty(prop,size,decl.getPropertyPriority(prop))
    }
  }
}
