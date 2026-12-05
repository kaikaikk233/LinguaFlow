import { createHash } from 'node:crypto'
import { JSDOM } from 'jsdom'
import { extractArticle, importArticle } from './import.mjs'
import { parsePublicUrl } from './network.mjs'

const maxItems = 9
const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const voaHost = 'learningenglish.voanews.com'
const voaArticle = (url) => url.hostname === voaHost && /^\/a\/.*\d+\.html$/i.test(url.pathname)
const nasaArticle = (url) => url.hostname === 'www.nasa.gov' && /^\/(news-release|technology)\/[\w/-]+\/$/i.test(url.pathname)
const globalArticle = (url) => url.hostname === 'globalvoices.org' && /^\/\d{4}\/\d{2}\/\d{2}\/[\w%/-]+\/$/i.test(url.pathname)

function sourceUrl(input, allow) {
  try {
    const url = parsePublicUrl(input)
    if (url.protocol !== 'https:' || !allow(url)) return undefined
    url.search = ''
    return url
  } catch { return undefined }
}

function date(value) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : undefined
}

function summary(value, fallback) {
  const result = clean(value?.replace(/<[^>]+>/g, ' ')) || clean(fallback)
  if (result.length <= 230) return result
  const prefix = result.slice(0, 227)
  const sentence = prefix.match(/^(.{90,}[.!?])\s/s)?.[1]
  return sentence ?? prefix.replace(/\s+\S*$/, '') + '…'
}

function entry(publisher, key, values) {
  // Independent of timestamps, title edits, tracking parameters and display order.
  const identity = createHash('sha256').update(key).digest('hex').slice(0, 24)
  return { ...values, id: 'external-' + publisher + '-' + identity, publisher }
}

async function getSource(url, request, signal, accept, limit) {
  const result = await request(url, { accept, signal, limit })
  if (result.status !== 200) throw new Error('Source HTTP ' + result.status)
  return result.body
}

export function parseFeed(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported XML declarations')
  const dom = new JSDOM(xml, { contentType: 'application/xml' })
  try {
    const channel = dom.window.document.querySelector('rss > channel')
    if (!channel) throw new Error('Invalid RSS feed')
    return [...channel.children].filter((node) => node.localName === 'item').slice(0, 30).map((item) => {
      const values = (name) => [...item.children].filter((child) => child.localName === name).map((child) => child.textContent.trim())
      return { title: clean(values('title')[0]).slice(0, 300), link: values('link')[0], author: clean(values('creator').join(', ')).slice(0, 200),
        published: date(values('pubDate')[0]), description: values('description')[0], html: values('encoded')[0],
        categories: values('category').join(' ') }
    }).filter(({ title, link }) => title && link)
  } finally { dom.window.close() }
}

async function rss(url, request, signal) {
  return parseFeed(await getSource(url, request, signal, 'application/rss+xml, application/xml, text/xml', 1_600_000))
}

const syndication = /\b(?:associated press|agence france[- ]presse|reuters|afp|ap news)\b|\b(?:first|originally) (?:appeared|published|posted|ran)\b|\b(?:republished|reprinted|reproduced|used|shared|adapted) (?:here )?with permission\b|all rights reserved|\(AP\)|\bAP (?:reporting|photo|writer|reporter|contributed)\b/i
const partner = /\b(?:in (?:a )?(?:partnership|collaboration) with|cross[- ]posted|courtesy of|an edited version|appeared first|translations? (?:are|is) published with)\b/i
const nasaCredit = /^(?:Credit:\s*)?NASA$/i
const nasaBranding = /(?:logotype|logo|insignia|meatball|nasa[-_ ]*worm|nasa[-_ ]*emblem)/i

function cleanFeedArticle(item, url, inspect) {
  return extractArticle('<article>' + item.html + '</article>', url, (document) => {
    const metadata = inspect(document)
    document.querySelectorAll('figure, figcaption, blockquote, .wp-caption, .wp-block-image, .hds-discover-more, .hds-meta-data, .sharedaddy, .gv-post-attribution').forEach((node) => node.remove())
    return metadata
  })
}

async function globalVoices(request, signal) {
  const items = await rss('https://globalvoices.org/feed/', request, signal)
  return items.flatMap((item) => {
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
        author: item.author, published: item.published, summary: summary(item.description, article.paragraphs[0]), category })]
    } catch { return [] }
  }).slice(0, maxItems)
}

async function nasa(request, signal) {
  const items = await rss('https://www.nasa.gov/feed/', request, signal)
  return items.flatMap((item) => {
    const url = sourceUrl(item.link, nasaArticle)
    if (!url || !item.author || !item.html || /\b(?:JPL|Caltech|ESA|SpaceX)\b/i.test(item.author)) return []
    try {
      const article = cleanFeedArticle(item, url, (document) => {
        const body = clean(document.body.textContent)
        if (syndication.test(body) || partner.test(body) || /(?:©|copyright ©)/i.test(body)) throw new Error('Story has separate rights')
        for (const credit of document.querySelectorAll('[class*="credit"], figcaption')) {
          if (!nasaCredit.test(clean(credit.textContent))) continue
          const media = credit.closest('figure, .hds-media')
          const node = media?.querySelector('img')
          const image = sourceUrl(node?.getAttribute('src') || node?.getAttribute('data-src'),
            (candidate) => candidate.hostname === 'www.nasa.gov' && /^\/wp-content\/uploads\/[\w./%-]+\.(?:jpe?g|png|webp)$/i.test(candidate.pathname))
          const caption = clean(media?.querySelector('figcaption, [class*="caption"]')?.textContent).replace(/(?:Credit:\s*)?NASA\s*$/i, '')
          const description = clean(node?.getAttribute('alt')) || clean(caption)
          if (image && description.length > 12 && !nasaBranding.test(description + ' ' + decodeURIComponent(image.pathname))) {
            return { image: String(image) }
          }
        }
      })
      const paragraphs = article.paragraphs.filter((line) => !/^(?:\d+\s+min read|-{2,}\s*end\s*-{2,}|[\w.%+-]+@[\w.-]+\.gov|\d{3}[- ]\d{3}[- ]\d{4})$/i.test(line))
      if (!paragraphs.length) return []
      return [entry('nasa', url.pathname, { title: item.title, paragraphs, source: String(url), author: item.author,
        published: item.published, summary: summary(item.description, paragraphs[0]), category: '科学', image: article.image })]
    } catch { return [] }
  }).slice(0, maxItems)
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

async function voa(request, signal) {
  const feeds = [
    ['https://' + voaHost + '/api/zmg_pl-vomx-tpeymtm', '科学'],
    ['https://' + voaHost + '/api/zoroqql-vomx-tpeptpqq', '语言'],
  ]
  const results = await Promise.allSettled(feeds.map(async ([url, category]) =>
    (await rss(url, request, signal)).slice(0, 5).map((item) => ({ ...item, category }))))
  if (results.every((result) => result.status === 'rejected')) throw new Error('VOA feeds unavailable')
  const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : [])
  const articles = []
  let robots
  const articleRequest = (url, options) => url.pathname === '/robots.txt' ? robots ??= request(url, options) : request(url, options)
  for (let offset = 0; offset < items.length && !signal.aborted; offset += 3) {
    const group = await Promise.allSettled(items.slice(offset, offset + 3).map(async (item) => {
      const url = sourceUrl(item.link, voaArticle)
      if (!url) return undefined
      const article = await importArticle(url, articleRequest, { allow: voaArticle, inspect: inspectVoa, signal })
      const key = new URL(article.source).pathname.match(/\d+\.html$/)?.[0]
      return entry('voa', key, { title: item.title, paragraphs: article.paragraphs, source: article.source,
        author: article.creditedAuthor ?? article.author ?? 'VOA Learning English', published: date(article.published) ?? item.published,
        summary: summary(item.description, article.paragraphs[0]), category: item.category, audio: article.audio })
    }))
    articles.push(...group.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []))
  }
  if (items.length && !articles.length) throw new Error('VOA eligible stories unavailable')
  return articles.slice(0, maxItems)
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
  return entry('gutenberg', String(book.id), { title: clean(book.title).slice(0, 300), paragraphs, author, published,
    source: ebookSource + book.id, summary: summary(undefined, paragraphs[0]), category: '文学', excerpt: true })
}

async function gutenberg(request, signal, now) {
  const json = JSON.parse(await getSource('https://gutendex.com/books/?languages=en', request, signal, 'application/json', 300_000))
  if (!Array.isArray(json.results)) throw new Error('Invalid Gutendex catalog')
  const maxDeath = new Date(now).getUTCFullYear() - 101
  const classicAuthor = (person) => Number.isInteger(person.death_year) && person.death_year <= maxDeath
  const eligible = json.results.filter((book) => gutenbergId(book.id) && clean(book.title) && book.copyright === false &&
    book.languages?.includes('en') && book.media_type === 'Text' && book.authors?.length && book.authors.every(classicAuthor) &&
    (!book.translators || book.translators.every(classicAuthor)) && Object.keys(book.formats ?? {}).some((type) => type.startsWith('text/plain')))
  const start = Math.floor(now / 86_400_000) % Math.max(1, eligible.length)
  const rotating = [...eligible.slice(start), ...eligible.slice(0, start)].slice(0, 6)
  const results = await Promise.allSettled(rotating.map(async (book) => {
    const file = ebookMirror + book.id + '/pg' + book.id + '.txt'
    const body = await getSource(file, request, signal, 'text/plain', 1_600_000)
    return classicExcerpt(book, body)
  }))
  const excerpts = results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : [])
  if (eligible.length && !excerpts.length) throw new Error('Classic text mirror unavailable')
  return excerpts
}

export const publishers = { voa, 'global-voices': globalVoices, nasa, gutenberg }
