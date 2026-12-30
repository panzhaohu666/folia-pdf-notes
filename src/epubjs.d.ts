// epub.js 只在包入口声明类型。这里仅引入归档、书脊和目录解析器，不加载其 iframe 阅读器。
declare module 'epubjs/src/archive' {
  export default class Archive {
    open(input: Uint8Array): Promise<unknown>
    getText(url: string): Promise<string> | undefined
    getBlob(url: string, mimeType: string): Promise<Blob> | undefined
    destroy(): void
  }
}
declare module 'epubjs/src/packaging' {
  export { default } from 'epubjs/types/packaging'
}
declare module 'epubjs/src/navigation' {
  export { default } from 'epubjs/types/navigation'
}
