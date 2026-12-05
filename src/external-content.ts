import { db, estimateDifficulty, publisherIds, wordCount, type Article, type PublisherId } from './data'
import ipaddr from 'ipaddr.js'
import publisherInfo from '../shared/publishers.json'

export { publisherInfo }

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

export function articleImageUrl(article: Article) {
  if (article.original && article.cover !== undefined) return '/covers/' + article.cover + '.jpg'
  const raw = article.image ?? article.external?.image
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    const host = url.hostname.replace(/\.$/, '')
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && host.includes('.') &&
        !ipaddr.isValid(host) && !/\.(local|internal|localhost|test|invalid|onion|home|lan)$/i.test(host)) return url.href
  } catch { /* Ignore malformed image links in older data. */ }
  return undefined
}

export function externalAudio(article: Article) {
  const raw = article.external?.audio
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash) return undefined
    if (article.external?.publisher === 'voa' && url.hostname === 'voa-audio.voanews.eu' &&
        /^\/vle\/[\w/-]+\.mp3$/i.test(url.pathname)) return url.href
  } catch { /* Ignore malformed media links. */ }
  return undefined
}

export type FeedEntry = Pick<Article, 'id' | 'title' | 'paragraphs' | 'summary' | 'category' | 'source' | 'author' | 'published' |
  'image' | 'imageAlt' | 'imageCredit'> & { publisher: PublisherId; excerpt?: boolean; audio?: string; collected?: number }
type FeedSource = {
  publisher: PublisherId; articles: FeedEntry[]; synced: number; status: 'ready' | 'stale' | 'unavailable' | 'pending'
}
export type CatalogStatus = { sources: FeedSource[]; cursor?: string; ids?: string[]; more?: boolean;
  total?: number; updated?: number; filling?: boolean; updating?: boolean }

export function asExternalArticle({ publisher, excerpt, audio, collected, ...entry }: FeedEntry, created = 0): Article {
  return { ...entry, created: collected ?? created, level: estimateDifficulty(entry.paragraphs).level, original: false,
    external: { publisher, excerpt, audio } }
}

export function refreshedArticleImage(article: Article, refreshed?: Article): Article {
  if (!refreshed?.image) return article
  return { ...article, image: refreshed.image, imageAlt: refreshed.imageAlt, imageCredit: refreshed.imageCredit }
}

export async function syncDiscovery(force: boolean, signal: AbortSignal) {
  let catalog: CatalogStatus | undefined
  for (let batch = 0; batch < 3; batch++) {
    const cursor = (await db.catalogSync.get('catalog'))?.cursor
    const manual = force && batch === 0
    const response = await fetch('/api/discover' + (manual ? '/refresh' : ''), {
      method: manual ? 'POST' : 'GET', headers: cursor ? { 'x-catalog-cursor': cursor } : undefined, signal,
    })
    catalog = await response.json() as CatalogStatus
    if (!response.ok || !Array.isArray(catalog.sources)) throw new Error('无法读取外刊目录。')
    const { cursor: next, ids, sources } = catalog
    await db.transaction('rw', [db.catalog, db.catalogSync, db.articles], async () => {
      if (next && (await db.catalogSync.get('catalog'))?.cursor !== cursor) return
      const articles = sources.filter((source) => publisherIds.includes(source.publisher)).flatMap((source) =>
        source.articles.filter((item) => item.publisher === source.publisher).map((item) => asExternalArticle(item, source.synced)))
      if (ids?.length) {
        const active = new Set(ids)
        const expired = (await db.catalog.toCollection().primaryKeys()).filter((id) => !active.has(id))
        if (expired.length) await db.catalog.bulkDelete(expired)
      }
      if (articles.length) {
        const snapshots = await db.articles.bulkGet(articles.map((article) => article.id))
        const updates = snapshots.flatMap((snapshot, index) => {
          const latest = articles[index]
          return snapshot?.external?.publisher === latest.external?.publisher && snapshot &&
            latest.image && latest.image !== snapshot.image ? [refreshedArticleImage(snapshot, latest)] : []
        })
        if (updates.length) await db.articles.bulkPut(updates)
        await db.catalog.bulkPut(articles)
      }
      if (next) await db.catalogSync.put({ id: 'catalog', cursor: next })
    })
    if (!catalog.more) break
  }
  return catalog!
}
