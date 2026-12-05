import { db, estimateDifficulty, publisherIds, wordCount, type Article, type PublisherId } from './data'
import { request } from './ui'

export const publisherInfo = {
  voa: { name: 'VOA Learning English', license: 'VOA 原创内容使用条款', licenseUrl: 'https://learningenglish.voanews.com/p/5374.html' },
  'global-voices': { name: 'Global Voices', license: 'CC BY 3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/' },
  nasa: { name: 'NASA', license: 'NASA 内容使用指南', licenseUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/' },
  gutenberg: { name: 'Project Gutenberg', license: 'Project Gutenberg License', licenseUrl: 'https://www.gutenberg.org/policy/license' },
} satisfies Record<PublisherId, { name: string; license: string; licenseUrl: string }>

export function sourceName(article: Article) {
  if (article.external) return publisherInfo[article.external.publisher].name
  if (article.original) return 'LinguaFlow 原创'
  if (article.source) {
    try { return new URL(article.source).hostname.replace(/^www\./, '') }
    catch { /* Legacy local imports may lack a valid source URL. */ }
  }
  return '本地导入'
}

export const readingMinutes = (article: Article) => Math.max(1, Math.ceil(wordCount(article.paragraphs.join(' ')) / 130))

export function displayDate(published?: string) {
  return published && /^\d{4}-\d{2}-\d{2}/.test(published) ? published.slice(0, 10) : published
}

export function externalMedia(article: Article, kind: 'image' | 'audio') {
  const raw = article.external?.[kind]
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash) return undefined
    if (kind === 'image' && article.external?.publisher === 'nasa' && url.hostname === 'www.nasa.gov' &&
        /^\/wp-content\/uploads\/[\w./%-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname) &&
        !/(?:logotype|logo|insignia|meatball|nasa[-_ ]*worm|nasa[-_ ]*emblem)/i.test(decodeURIComponent(url.pathname))) return url.href
    if (kind === 'audio' && article.external?.publisher === 'voa' && url.hostname === 'voa-audio.voanews.eu' &&
        /^\/vle\/[\w/-]+\.mp3$/i.test(url.pathname)) return url.href
  } catch { /* Ignore malformed media links. */ }
  return undefined
}

const coverByTopic: Record<string, number> = { 城市: 0, 社会: 0, 生活: 1, 自然: 2, 文化: 3, 文学: 3, 科学: 4, 语言: 1 }
type FeedEntry = Pick<Article, 'id' | 'title' | 'paragraphs' | 'summary' | 'category' | 'source' | 'author' | 'published'> &
  { publisher: PublisherId; excerpt?: boolean; image?: string; audio?: string }
type FeedSource = {
  publisher: PublisherId; articles: FeedEntry[]; synced: number; status: 'ready' | 'stale' | 'unavailable'
}

export function asExternalArticle({ publisher, excerpt, image, audio, ...entry }: FeedEntry, created = 0): Article {
  return { ...entry, created, level: estimateDifficulty(entry.paragraphs).level, original: false,
    cover: coverByTopic[entry.category] ?? 0, external: { publisher, excerpt, image, audio } }
}

export async function syncDiscovery(force: boolean, signal: AbortSignal) {
  const { sources } = await request<{ sources: FeedSource[] }>('/api/discover' + (force ? '/refresh' : ''), force ? {} : undefined, signal)
  if (!Array.isArray(sources)) throw new Error('无法读取外刊目录。')
  await db.transaction('rw', db.feeds, async () => {
    for (const source of sources) {
      if (!publisherIds.includes(source.publisher) || !source.synced || !Array.isArray(source.articles)) continue
      const previous = await db.feeds.get(source.publisher)
      if (previous && previous.synced >= source.synced) continue
      const articles = source.articles.filter((item) => item.publisher === source.publisher)
        .map((article) => asExternalArticle(article, source.synced))
      await db.feeds.put({ publisher: source.publisher, articles, synced: source.synced })
    }
  })
  return sources
}
