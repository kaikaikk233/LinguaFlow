import { Readability } from '@mozilla/readability'
import { JSDOM } from 'jsdom'
import robotsParser from 'robots-parser'
import { importer, parsePublicUrl, publicRequest } from './network.mjs'
import { chooseArticleImage, documentImages } from './article-images.mjs'

function deniedByMetadata(document) {
  const directives = [...document.querySelectorAll('meta[name]')]
    .filter((node) => /^(robots|googlebot|linguaflow)$/i.test(node.getAttribute('name') ?? ''))
    .map((node) => node.content).join(' ')
  return /\b(noindex|noarchive|nosnippet|none)\b/i.test(directives) ||
    [...document.querySelectorAll('script[type="application/ld+json"]')].some((node) =>
      /"isAccessibleForFree"\s*:\s*(?:false|"false"|0)/i.test(node.textContent ?? '')) ||
    Boolean(document.querySelector('meta[property="article:content_tier"][content="locked"], [data-paywall="true"]'))
}

export function extractArticle(html, url, inspect, images = []) {
  const dom = new JSDOM(html, { url: String(url) })
  try {
    const { document } = dom.window
    if (deniedByMetadata(document)) throw new Error('网站限制使用此页面，或正文需要订阅。')
    const image = chooseArticleImage([...images, ...documentImages(document)], url)
    const metadata = inspect?.(document)
    const date = document.querySelector('meta[property="article:published_time"], meta[name="date"], time[datetime]')
    const published = date?.getAttribute('content') ?? date?.getAttribute('datetime') ?? undefined
    document.querySelectorAll('script,style,iframe,object,embed,form').forEach((node) => node.remove())
    const article = new Readability(document, { charThreshold: 160, maxElemsToParse: 35000 }).parse()
    if (!article?.content || !article.textContent || article.textContent.trim().length < 160) {
      throw new Error('没有找到足够的正文，网页可能需要登录或浏览器渲染。')
    }
    const template = document.createElement('template')
    template.innerHTML = article.content
    const paragraphs = [...template.content.querySelectorAll('p,h2,h3,h4,li,blockquote,pre')]
      .filter((node) => !node.querySelector('p,h2,h3,h4,li,blockquote,pre'))
      .map((node) => node.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean)
    if (!paragraphs.length) paragraphs.push(...article.textContent.trim().split(/\n\s*\n/).filter(Boolean))
    if (paragraphs.length > 1500 || paragraphs.join(' ').length > 150000) throw new Error('网页正文过长，请分篇粘贴。')
    return { ...metadata, ...image, title: (article.title ?? '未命名文章').trim().slice(0, 300) || '未命名文章', paragraphs,
      source: String(url), author: article.byline?.trim().slice(0, 200),
      published: (article.publishedTime ?? published)?.slice(0, 120) }
  } finally {
    dom.window.close()
  }
}

export async function fetchPublicDocument(input, request = publicRequest, { allow = () => true,
  signal = AbortSignal.timeout(16_000), accept = 'text/html,application/xhtml+xml', limit = 1_500_000 } = {}) {
  let url = parsePublicUrl(input)
  for (let redirect = 0; redirect <= 3; redirect++) {
    if (!allow(url)) throw new Error('网页超出内容源的允许范围。')
    const robotsUrl = new URL('/robots.txt', url)
    const robots = await request(robotsUrl, { limit: 256_000, signal, accept: 'text/plain' })
    if (robots.status === 200 && robotsParser(String(robotsUrl), robots.body).isAllowed(String(url), importer) === false) {
      throw new Error('网站的 robots.txt 禁止导入此路径。')
    }
    if (![200, 404, 410].includes(robots.status)) throw new Error('无法确认网站的导入规则。')
    const page = await request(url, { limit, signal, accept })
    if ([301, 302, 303, 307, 308].includes(page.status)) {
      const destination = page.headers.get('location')
      if (!destination) throw new Error('网页返回了异常重定向。')
      url = parsePublicUrl(new URL(destination, url))
      continue
    }
    if (/\b(noindex|noarchive|nosnippet|none)\b/i.test(page.headers.get('x-robots-tag') ?? '')) {
      throw new Error('网站限制导入该页面。')
    }
    return { ...page, url }
  }
  throw new Error('网页重定向次数过多。')
}

export async function importArticle(input, request = publicRequest, { inspect, images, ...options } = {}) {
  const page = await fetchPublicDocument(input, request, options)
  if (page.status !== 200 || !/^(text\/html|application\/xhtml\+xml)\b/i.test(page.headers.get('content-type') ?? '')) {
    throw new Error('网页未返回可导入的 HTML 正文（HTTP ' + page.status + '）。')
  }
  return extractArticle(page.body, page.url, inspect, images)
}
