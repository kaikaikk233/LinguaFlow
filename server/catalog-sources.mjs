import { JSDOM } from 'jsdom'
import { importArticle } from './import.mjs'
import { publishers, articleArt, cleanFeedArticle, date, entry, getSource, parseFeed, rss, sourceUrl, summary, syndication } from './publishers.mjs'

const noaaOrigin = 'https://oceanservice.noaa.gov'
const owidOrigin = 'https://ourworldindata.org'
const noaaArticle = (url) => url.origin === noaaOrigin && /^\/facts\/(?!oceanfacts-)[\w-]+\.html$/.test(url.pathname)
const owidArticle = (url) => url.origin === owidOrigin && /^\/[a-z0-9-]+$/.test(url.pathname)
const earthArticle = (url) => url.hostname === 'science.nasa.gov' && /^\/earth\/earth-observatory\/[\w-]+\/$/.test(url.pathname)
const robotsCache = new WeakMap()
const indexes = new WeakMap()

export function articleTopic(text, fallback) {
  const categories = [
    ['心理', /\b(?:mental health|depression|suicide|anxiety|well.being|loneliness|happiness)\b/i],
    ['教育', /\b(?:schools?|education|literacy|teachers?|learning)\b/i],
    ['经济', /\b(?:trade|poverty|income|economic|economy|inequality|wages|employment|taxes|prices?)\b/i],
    ['历史', /\b(?:history|historical|centur(?:y|ies)|archaeolog|ancient|homestead)\b/i],
    ['健康', /\b(?:health|disease|smoking|tuberculosis|malaria|measles|medications|vaccines|medicine|cancer)\b/i],
    ['生活', /\b(?:food|diet|water|transport|cities|homes|city|roads|air conditioning|energy use)\b/i],
    ['自然', /\b(?:ocean|fish|biodiversity|climate|nature|storm|forest|animals|carbon|ice|marine)\b/i],
    ['社会', /\b(?:democracy|migran\w*|immigra\w*|populations?|religion|crime|society|social)\b/i],
  ]
  return categories.find(([, pattern]) => pattern.test(text))?.[0] ?? fallback
}

function assertOriginal(document) {
  const content = document.querySelector('article, main, #main-content, #content') ?? document.body
  const copy = content.cloneNode(true)
  copy.querySelectorAll('figure, figcaption, nav, aside, footer, script, style').forEach((node) => node.remove())
  if (syndication.test(copy.textContent) || /\b(?:licensed for use only|may not be reproduced|copyrighted material)\b/i.test(copy.textContent)) {
    throw new Error('Article has separate rights')
  }
}

async function cachedIndex(request, name, load) {
  const memory = indexes.get(request) ?? new Map()
  indexes.set(request, memory)
  const cached = memory.get(name)
  if (cached && Date.now() - cached.at < 6 * 60 * 60_000) return cached.promise
  const promise = load()
  memory.set(name, { at: Date.now(), promise })
  try { return await promise }
  catch (error) { memory.delete(name); throw error }
}

function withRobotsCache(request) {
  const cache = robotsCache.get(request) ?? new Map()
  robotsCache.set(request, cache)
  return (url, options) => {
    if (url.pathname !== '/robots.txt') return request(url, options)
    const previous = cache.get(url.origin)
    if (previous && Date.now() - previous.at < 15 * 60_000) return previous.promise
    const promise = request(url, options).then((result) => {
      if (![200, 404, 410].includes(result.status)) cache.delete(url.origin)
      return result
    }, (error) => { cache.delete(url.origin); throw error })
    cache.set(url.origin, { at: Date.now(), promise })
    return promise
  }
}

async function readArticles(candidates, request, signal, { publisher, allow, fallback, sourceName, inspect }) {
  const articleRequest = withRobotsCache(request)
  const results = []
  let count = 0
  const workers = Array.from({ length: Math.min(candidates.length, 4) }, async () => {
    while (count < candidates.length && !signal.aborted) {
      const candidate = candidates[count++]
      try {
        const result = await importArticle(candidate.url, articleRequest, { allow, signal, inspect(document) {
          assertOriginal(document)
          return inspect?.(document)
        } })
        const url = sourceUrl(result.source, allow)
        if (!url) continue
        const title = result.title.replace(/\s*[-|·]\s*(?:Our World in Data|NOAA's National Ocean Service)\s*$/i, '')
        results.push(entry(publisher, url.pathname, { title, paragraphs: result.paragraphs, source: String(url),
          author: result.author || result.creditedAuthor || candidate.author || sourceName, published: date(result.published) || candidate.published,
          summary: summary(candidate.description, result.paragraphs[0]), category: candidate.category ?? articleTopic(title, fallback), ...articleArt(result) }))
      } catch { /* Skip individual restricted, unavailable, and non-article pages. */ }
    }
  })
  await Promise.all(workers)
  if (!results.length && signal.aborted) throw signal.reason
  return results
}

function interleave(groups) {
  const output = []
  for (let index = 0; groups.some((list) => index < list.length); index++) {
    for (const list of groups) if (list[index]) output.push(list[index])
  }
  return output
}

async function noaa(request, signal, _now, page) {
  const categories = [['basics', '自然'], ['oceanlife', '自然'], ['economy', '经济'],
    ['ecosystems', '自然'], ['health', '健康'], ['maritime', '历史'], ['technology', '科技'],
    ['tidescurrents', '自然'], ['places', '地理'], ['science', '科学']]
  const getIndex = (name) => cachedIndex(request, 'noaa/' + name, async () => {
    const html = await getSource(noaaOrigin + '/facts/' + name, request, signal, 'text/html', 800_000)
    const dom = new JSDOM(html)
    try {
      return [...new Map([...dom.window.document.querySelectorAll('a[href]')].flatMap((node) => {
        const url = sourceUrl(new URL(node.getAttribute('href'), noaaOrigin), noaaArticle)
        return url && node.textContent.trim().length > 8 ? [[url.href, { url: url.href, title: node.textContent.trim() }]] : []
      })).values()]
    } finally { dom.window.close() }
  })
  const index = page === 0 ? await getIndex('') : interleave(await Promise.all(categories.filter((_, index) => index % 2 === (page - 1) % 2)
    .map(async ([name, category]) => (await getIndex('oceanfacts-' + name + '.html')).map((item) => ({ ...item, category })))))
  const offset = page === 0 ? 0 : Math.floor((page - 1) / 2) * 14
  return readArticles(index.slice(offset, offset + 14), request, signal,
    { publisher: 'noaa', allow: noaaArticle, fallback: '自然', sourceName: 'NOAA Ocean Service' })
}

async function ourWorldInData(request, signal, _now, page) {
  let items
  if (page === 0) {
    items = (await rss(owidOrigin + '/atom.xml', request, signal)).map((item) => ({ ...item, url: item.link }))
  } else {
    const index = await cachedIndex(request, 'owid/sitemap', async () => {
      const xml = await getSource(owidOrigin + '/sitemap.xml', request, signal, 'application/xml', 4_500_000)
      const groups = new Map()
      for (const match of xml.matchAll(/<loc>(https:\/\/ourworldindata\.org\/([a-z0-9-]+))<\/loc>/g)) {
        const [, url, slug] = match
        const title = slug.replaceAll('-', ' ')
        if (!eligibleOwid(title) || slug.split('-').length < 4) continue
        const category = articleTopic(title, '社会')
        const list = groups.get(category) ?? []
        list.push({ url, title, category })
        groups.set(category, list)
      }
      return interleave([...groups.values()])
    })
    const offset = (page - 1) * 13
    items = index.slice(offset, offset + 13)
  }
  return readArticles(items.filter((item) => eligibleOwid(item.title) && sourceUrl(item.url, owidArticle)), request, signal, {
    publisher: 'owid', allow: owidArticle, fallback: '社会', sourceName: 'Our World in Data',
    inspect(document) {
      if (!document.querySelector('article,[property="og:type"][content="article"]')) throw new Error('Not a research article')
      const creditedAuthor = document.querySelector('[rel="author"], [class*="article-authors"], [class*="authors"]')?.textContent.trim().replace(/^By\s+/i, '').slice(0, 200)
      return { creditedAuthor }
    },
  })
}

const eligibleOwid = (title) => title && !/\b(?:we.re hiring|hiring|job opening|our new topic page|introducing new|webinar|newsletter|fundraising|new feature|cookie notice|end.of.year quiz)\b/i.test(title)

async function earthObservatory(request, signal, _now, page) {
  const feed = page % 2 ? '22414%2C19791' : '19791%2C22453'
  const number = Math.floor(page / 2) + 1
  const url = 'https://science.nasa.gov/feed/?science_org=' + feed + (number > 1 ? '&paged=' + number : '')
  const xml = await getSource(url, request, signal, 'application/rss+xml, application/xml', 2_400_000)
  // NASA Science emits two adjacent namespace attributes without a separating space.
  const items = parseFeed(xml.replace('"xmlns:media=', '" xmlns:media='))
  return items.flatMap((item) => {
    const url = sourceUrl(item.link, earthArticle)
    if (!url || !item.html) return []
    try {
      const result = cleanFeedArticle(item, url, assertOriginal)
      return [entry('earth-observatory', url.pathname, { title: item.title, paragraphs: result.paragraphs, source: String(url),
        author: item.author || 'NASA Earth Observatory', published: item.published, summary: summary(item.description, result.paragraphs[0]),
        category: articleTopic(item.title, '地理'), ...articleArt(result) })]
    } catch { return [] }
  })
}

export const catalogSources = {
  voa: { read: publishers.voa, pages: 6 },
  'global-voices': { read: publishers['global-voices'], pages: 18 },
  owid: { read: ourWorldInData, pages: 18 },
  nasa: { read: publishers.nasa, pages: 15 },
  noaa: { read: noaa, pages: 22 },
  gutenberg: { read: publishers.gutenberg, pages: 15 },
  'earth-observatory': { read: earthObservatory, pages: 24 },
}
