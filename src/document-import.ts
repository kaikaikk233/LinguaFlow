import { parsePlain } from './data'

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const limit = 150_000

async function readDocx(file: File) {
  const { unzipSync, strFromU8 } = await import('fflate')
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (item) => item.name === 'word/document.xml' && item.originalSize <= 8_000_000,
  })
  const content = files['word/document.xml']
  if (!content) throw new Error('无法读取 Word 文档正文，或文件过大。')
  const xml = strFromU8(content)
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Word 文档格式不受支持。')
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  return [...document.getElementsByTagNameNS(wordNamespace, 'p')].map((paragraph) =>
    [...paragraph.getElementsByTagNameNS(wordNamespace, 't')].map((node) => node.textContent).join('').trim(),
  ).filter(Boolean).join('\n\n')
}

async function readPdf(file: File) {
  const [pdf, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true, stopAtErrors: true })
  try {
    const document = await task.promise
    if (document.numPages > 160) throw new Error('PDF 最多支持 160 页，请先拆分文档。')
    const blocks: string[] = []
    let size = 0
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent()
      let block = ''
      let previousY: number | undefined
      let previousHeight = 0
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const y = item.transform[5]
        if (previousY !== undefined && Math.abs(previousY - y) > 1.7 * Math.max(previousHeight, item.height, 8)) {
          if (block.trim()) blocks.push(block.trim())
          block = ''
        }
        block += (block ? ' ' : '') + item.str.trim()
        previousY = y
        if (item.height) previousHeight = item.height
        size += item.str.length + 1
        if (size > limit) throw new Error('PDF 正文过长，请先拆分文档。')
      }
      if (block.trim()) blocks.push(block.trim())
      page.cleanup()
    }
    if (!blocks.length) throw new Error('此 PDF 没有可提取的文本层。')
    return blocks.join('\n\n')
  } finally { await task.destroy() }
}

export async function readDocument(file: File) {
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  if (!['txt', 'md', 'docx', 'pdf'].includes(extension ?? '')) throw new Error('请选择 TXT、Markdown、PDF 或 DOCX 文件。')
  if (file.size > (extension === 'txt' || extension === 'md' ? 660_000 : 20_000_000)) throw new Error('文件过大，请先拆分文档。')
  const body = extension === 'pdf' ? await readPdf(file) : extension === 'docx' ? await readDocx(file)
    : new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  const parsed = parsePlain(body, extension === 'md')
  return { ...parsed, title: (parsed.title || file.name.replace(/\.[^.]+$/, '')).slice(0, 300) }
}
