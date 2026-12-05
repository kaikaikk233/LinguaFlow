import { createHash } from 'node:crypto'
import { JSDOM } from 'jsdom'
import { extractArticle, importArticle } from './import.mjs'
import { parsePublicUrl } from './network.mjs'
import { chooseArticleImage, feedImages } from './article-images.mjs'

const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const voaHost = 'learningenglish.voanews.com'
const voaArticle = (url) => url.hostname === voaHost && /^\/a\/.*\d+\.html$/i.test(url.pathname)
const nasaArticle = (url) => url.hostname === 'www.nasa.gov' && /^\/(news-release|technology)\/[\w/-]+\/$/i.test(url.pathname)
const globalArticle = (url) => url.hostname === 'globalvoices.org' && /^\/\d{4}\/\d{2}\/\d{2}\/[\w%/-]+\/$/i.test(url.pathname)

export function sourceUrl(input, allow) {
  try {
    const url = parsePublicUrl(input)
    if (url.protocol !== 'https:' || !allow(url)) return undefined
    url.search = ''
    return url
  } catch { return undefined }
}

export function date(value) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : undefined
}

export function summary(value, fallback) {
  const result = clean(value?.replace(/<[^>]+>/g, ' ')).replace(/\s+The post .{1,300} appeared first on [^.]+\.?\s*$/i, '') || clean(fallback)
  if (result.length <= 230) return result
  const prefix = result.slice(0, 227)
  const sentence = prefix.match(/^(.{90,}[.!?])\s/s)?.[1]
  return sentence ?? prefix.replace(/\s+\S*$/, '') + '…'
}

export function entry(publisher, key, values) {
  // Independent of timestamps, title edits, tracking parameters and display order.
  const identity = createHash('sha256').update(key).digest('hex').slice(0, 24)
  return { ...values, id: 'external-' + publisher + '-' + identity, publisher }
}

export async function getSource(url, request, signal, accept, limit) {
  const result = await request(url, { accept, signal, limit })
  if (result.status !== 200) throw new Error('Source HTTP ' + result.status)
  return result.body
}

export function parseSubscription(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ''))) throw new Error('Unsupported XML declarations')
  const dom = new JSDOM(xml, { contentType: 'application/xml' })
  try {
    const root = dom.window.document.documentElement
    const channel = root.localName === 'feed' ? root : [...root.children].find((node) => node.localName === 'channel')
    if (!channel) throw new Error('Invalid RSS feed')
    const title = clean([...channel.children].find((node) => node.localName === 'title')?.textContent).slice(0, 300)
    const items = [...channel.children].filter((node) => ['item', 'entry'].includes(node.localName)).slice(0, 40).map((item) => {
      const values = (name) => [...item.children].filter((child) => child.localName === name).map((child) => child.textContent.trim())
      const alternate = [...item.children].find((node) => node.localName === 'link' && [null, 'alternate'].includes(node.getAttribute('rel')))
      const author = values('creator').join(', ') || values('author').join(', ')
      return { title: clean(values('title')[0]).slice(0, 300), link: alternate?.getAttribute('href') || values('link')[0],
        author: clean(author).slice(0, 200), published: date(values('pubDate')[0] || values('published')[0] || values('updated')[0]),
        description: values('description')[0] || values('summary')[0], html: values('encoded')[0] || values('content')[0],
        categories: values('category').join(' '), images: feedImages(item) }
    }).filter(({ title, link }) => title && link)
    return { title, items }
  } finally { dom.window.close() }
}

export const parseFeed = (xml) => parseSubscription(xml).items

export async function rss(url, request, signal) {
  return parseFeed(await getSource(url, request, signal, 'application/rss+xml, application/atom+xml, application/xml, text/xml', 2_400_000))
}

export const syndication = /\b(?:associated press|agence france[- ]presse|reuters|afp|ap news)\b|\b(?:first|originally) (?:appeared|published|posted|ran)\b|\b(?:republished|reprinted|reproduced|used|shared|adapted) (?:here )?with permission\b|all rights reserved|\(AP\)|\bAP (?:reporting|photo|writer|reporter|contributed)\b/i
const partner = /\b(?:in (?:a )?(?:partnership|collaboration) with|cross[- ]posted|courtesy of|an edited version|appeared first|translations? (?:are|is) published with)\b/i
export const articleArt = ({ image, imageAlt, imageCredit }) => ({ image, imageAlt, imageCredit })

export function cleanFeedArticle(item, url, inspect) {
  return extractArticle('<article>' + item.html + '</article>', url, (document) => {
    const metadata = inspect(document)
    document.querySelectorAll('figure, figcaption, blockquote, .wp-caption, .wp-block-image, .hds-discover-more, .hds-meta-data, .sharedaddy, .gv-post-attribution').forEach((node) => node.remove())
    document.querySelectorAll('p').forEach((node) => {
      if (/^The post .{1,300} appeared first on [^.]+\.?$/i.test(clean(node.textContent))) node.remove()
    })
    return metadata
  }, item.images)
}

async function findMoreImages(articles, request, signal, allow) {
  const missing = articles.filter(({ image }) => !image).slice(0, 3)
  if (!missing.length || signal.aborted) return articles
  const imageSignal = AbortSignal.any([signal, AbortSignal.timeout(3500)])
  const byId = new Map()
  let robots
  const articleRequest = (url, options) => url.pathname === '/robots.txt' ? robots ??= request(url, options) : request(url, options)
  await Promise.allSettled(missing.map(async ({ id, source }) => {
    const page = await importArticle(source, articleRequest, { signal: imageSignal, allow })
    if (page.image) byId.set(id, articleArt(page))
  }))
  return articles.map((article) => ({ ...article, ...byId.get(article.id) }))
}

async function globalVoices(request, signal, _now, page = 0) {
  const items = await rss('https://globalvoices.org/feed/' + (page ? '?paged=' + (page + 1) : ''), request, signal)
  const articles = items.flatMap((item) => {
    const url = sourceUrl(item.link, globalArticle)
    if (!url || !item.author || !item.html || /^(guest contributor|guest author)$/i.test(item.author) ||
        /\b(?:partner content|republication|syndicated)\b/i.test(item.categories)) return []
    try {
      const article = cleanFeedArticle(item, url, (document) => {
        const body = clean(document.body.textContent)
        if (syndication.test(body) || partner.test(body) || document.querySelector('a[rel="license"]:not([href*="creativecommons.org/licenses/by/3.0"])')) {
          throw new Error('Story has separate rights')
        }
      })
      const category = /\b(?:environment|climate|agriculture|nature)\b/i.test(item.categories) ? '自然'
        : /\b(?:culture|language|literature|music|arts|film)\b/i.test(item.categories) ? '文化' : '社会'
      return [entry('global-voices', url.pathname, { title: item.title, paragraphs: article.paragraphs, source: String(url),
        author: item.author, published: item.published, summary: summary(item.description, article.paragraphs[0]), category, ...articleArt(article) })]
    } catch { return [] }
  })
  return findMoreImages(articles, request, signal, globalArticle)
}

async function nasa(request, signal, _now, page = 0) {
  const items = await rss('https://www.nasa.gov/feed/' + (page ? '?paged=' + (page + 1) : ''), request, signal)
  const articles = items.flatMap((item) => {
    const url = sourceUrl(item.link, nasaArticle)
    if (!url || !item.author || !item.html || /\b(?:JPL|Caltech|ESA|SpaceX)\b/i.test(item.author)) return []
    try {
      const article = cleanFeedArticle(item, url, (document) => {
        const body = clean(document.body.textContent)
        if (syndication.test(body) || partner.test(body) || /(?:©|copyright ©)/i.test(body)) throw new Error('Story has separate rights')
      })
      const paragraphs = article.paragraphs.filter((line) => !/^(?:\d+\s+min read|-{2,}\s*end\s*-{2,}|[\w.%+-]+@[\w.-]+\.gov|\d{3}[- ]\d{3}[- ]\d{4})$/i.test(line))
      if (!paragraphs.length) return []
      return [entry('nasa', url.pathname, { title: item.title, paragraphs, source: String(url), author: item.author,
        published: item.published, summary: summary(item.description, paragraphs[0]), category: '科学', ...articleArt(article) })]
    } catch { return [] }
  })
  return findMoreImages(articles, request, signal, nasaArticle)
}

function inspectVoa(document) {
  const root = document.querySelector('.wsw')
  const original = clean(root?.textContent)
  if (!original || syndication.test(original) || partner.test(original) ||
      !/(?:wrote|reported|produced|created) (?:this|the) (?:story|lesson|report|program|article) for VOA Learning English/i.test(original)) {
    throw new Error('VOA original credit could not be confirmed')
  }
  const credit = [...root.querySelectorAll('p')].map((node) => clean(node.textContent).match(
    /^([A-Z][\p{L}.'’-]+(?: [A-Z][\p{L}.'’-]+){1,5}) (?:wrote|reported|produced|created) (?:this|the) (?:story|lesson|report|program|article) for VOA Learning English/u,
  )).find(Boolean)
  const media = [...document.querySelectorAll('a[href], audio[src], source[src]')].map((node) => node.getAttribute('href') ?? node.getAttribute('src'))
  const mediaUrl = media.find((value) => sourceUrl(value,
    (url) => url.hostname === 'voa-audio.voanews.eu' && /^\/vle\/[\w/-]+\.mp3$/i.test(url.pathname)))
  document.querySelectorAll('figure, figcaption, blockquote, .img-caption').forEach((node) => node.remove())
  if (mediaUrl) {
    const audio = new URL(mediaUrl)
    audio.search = ''
    audio.hash = ''
    return { creditedAuthor: credit?.[1], audio: audio.href }
  }
  return { creditedAuthor: credit?.[1] }
}

async function voa(request, signal, _now, page = 0) {
  const feeds = [
    ['https://' + voaHost + '/api/zmg_pl-vomx-tpeymtm', '科学'],
    ['https://' + voaHost + '/api/zoroqql-vomx-tpeptpqq', '语言'],
    ['https://' + voaHost + '/api/zmmpql-vomx-tpey-_q', '生活'],
    ['https://' + voaHost + '/api/z_gjqyl-vomx-tpevmrov', '教育'],
    ['https://' + voaHost + '/api/zmypyl-vomx-tpeyry_', '语言'],
    ['https://' + voaHost + '/api/zjypq_l-vomx-tpebryqy', '历史'],
    ['https://' + voaHost + '/api/zqmiqol-vomx-tpei-mqp', '自然'],
  ]
  const batch = page === 0 ? feeds.slice(0, 2) : feeds.slice(page + 1, page + 2)
  if (!batch.length) return []
  const results = await Promise.allSettled(batch.map(async ([url, category]) =>
    (await rss(url, request, signal)).filter((item) => clean(item.description)).slice(0, page === 0 ? 8 : 18).map((item) => ({ ...item, category }))))
  if (results.every((result) => result.status === 'rejected')) throw new Error('VOA feeds unavailable')
  const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : [])
  const articles = []
  let robots
  const articleRequest = (url, options) => url.pathname === '/robots.txt' ? robots ??= request(url, options) : request(url, options)
  for (let offset = 0; offset < items.length && !signal.aborted; offset += 3) {
    const group = await Promise.allSettled(items.slice(offset, offset + 3).map(async (item) => {
      const url = sourceUrl(item.link, voaArticle)
      if (!url) return undefined
      const article = await importArticle(url, articleRequest, { allow: voaArticle, inspect: inspectVoa, images: item.images, signal })
      const key = new URL(article.source).pathname.match(/\d+\.html$/)?.[0]
      return entry('voa', key, { title: item.title, paragraphs: article.paragraphs, source: article.source,
        author: article.creditedAuthor ?? article.author ?? 'VOA Learning English', published: date(article.published) ?? item.published,
        summary: summary(item.description, article.paragraphs[0]), category: item.category, audio: article.audio, ...articleArt(article) })
    }))
    articles.push(...group.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []))
  }
  if (signal.aborted && !articles.length) throw signal.reason
  return articles
}

const ebookSource = 'https://www.gutenberg.org/ebooks/'
export const ebookMirror = 'https://mirror.cs.odu.edu/gutenberg-epub/'
const gutenbergId = (value) => Number.isSafeInteger(value) && value > 0 && value < 1_000_000
const openingSection = /^(?:(?:chapter|letter|stave)\s+(?:i|1|one)\b|i\.(?:\s|$))/i
const newSection = /^(?:chapter|letter|stave|book|part)\s+[ivxlcdm\d]+(?:[.:\s]|$)/i

export function classicExcerpt(book, body) {
  if (!gutenbergId(book.id) || !/^\*\*\* START OF THE PROJECT GUTENBERG EBOOK /m.test(body) ||
      /posted with (?:the )?permission of the copyright holder|copyrighted project gutenberg ebook/i.test(body.split(/\*\*\* END OF THE PROJECT/i)[0])) return undefined
  const normalized = body.replace(/\r/g, '')
  const start = normalized.match(/^\*\*\* START OF THE PROJECT GUTENBERG EBOOK [^\n]*\*\*\*\s*$/m)
  if (!start) return undefined
  const startOfBook = normalized.slice(start.index + start[0].length).split(/^\*\*\* END OF THE PROJECT/m)[0]
  const blocks = startOfBook.split(/\n[ \t]*\n+/).slice(0, 280).map(clean).filter(Boolean)
  const section = blocks.findIndex((block) => block.length < 100 && openingSection.test(block))
  const story = blocks.slice(section + 1).filter((block) => !/^\[?(?:the )?illustrations?\b|transcriber[’']s note/i.test(block))
  const firstParagraph = story.findIndex((line) => line.length >= 95 && line.length <= 2800 && /[.!?]/.test(line))
  if (firstParagraph < 0) return undefined
  const paragraphs = []
  let length = 0
  for (const paragraph of story.slice(firstParagraph, firstParagraph + 14)) {
    if (newSection.test(paragraph) || length + paragraph.length > 5400) break
    paragraphs.push(paragraph.replace(/_(\S[^_]*?)_/g, '$1'))
    length += paragraph.length
  }
  if (length < 350) return undefined
  const author = book.authors.map(({ name }) => name.split(', ').reverse().join(' ')).join(', ').slice(0, 200)
  const release = normalized.slice(0, start.index).match(/^(?:Release date|Posting Date):\s*(.+?)(?:\s+\[eBook|$)/im)?.[1]
  const published = release && date(release + ' UTC')
  const cover = Object.entries(book.formats ?? {}).filter(([type]) => /^image\//i.test(type)).map(([type, url]) => ({ type, url }))
  return entry('gutenberg', String(book.id), { title: clean(book.title).slice(0, 300), paragraphs, author, published,
    ...chooseArticleImage(cover, ebookSource + book.id),
    source: ebookSource + book.id, summary: summary(undefined, paragraphs[0]), category: '文学', excerpt: true })
}

async function gutenberg(request, signal, now, page = 0) {
  const json = JSON.parse(await getSource('https://gutendex.com/books/?languages=en' + (page ? '&page=' + (page + 1) : ''),
    request, signal, 'application/json', 300_000))
  if (!Array.isArray(json.results)) throw new Error('Invalid Gutendex catalog')
  const maxDeath = new Date(now).getUTCFullYear() - 101
  const classicAuthor = (person) => Number.isInteger(person.death_year) && person.death_year <= maxDeath
  const eligible = json.results.filter((book) => gutenbergId(book.id) && clean(book.title) && book.copyright === false &&
    book.languages?.includes('en') && book.media_type === 'Text' && book.authors?.length && book.authors.every(classicAuthor) &&
    (!book.translators || book.translators.every(classicAuthor)) && Object.keys(book.formats ?? {}).some((type) => type.startsWith('text/plain')))
  const results = await Promise.allSettled(eligible.slice(0, 10).map(async (book) => {
    const file = ebookMirror + book.id + '/pg' + book.id + '.txt'
    const body = await getSource(file, request, signal, 'text/plain', 1_600_000)
    return classicExcerpt(book, body)
  }))
  const excerpts = results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : [])
  if (eligible.length && !excerpts.length) throw new Error('Classic text mirror unavailable')
  return excerpts
}

export const publishers = { voa, 'global-voices': globalVoices, nasa, gutenberg }
