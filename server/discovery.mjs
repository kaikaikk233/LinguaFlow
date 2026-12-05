import { publisherRequest } from './network.mjs'
import { publishers } from './publishers.mjs'

const freshFor = 6 * 60 * 60_000
const retryAfter = 15 * 60_000
const manualCooldown = 60_000

function unique(articles) {
  const identities = new Set()
  const titles = new Set()
  return articles.filter((article) => {
    const title = article.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    if (identities.has(article.id) || titles.has(title)) return false
    identities.add(article.id)
    titles.add(title)
    return true
  })
}

export function createDiscovery({ adapters = publishers, request = publisherRequest, clock = Date.now, onFailure } = {}) {
  const sources = new Map(Object.entries(adapters).map(([publisher, load]) => [publisher, { load }]))
  function snapshot() {
    return { sources: [...sources].map(([publisher, { articles, synced = 0, failed }]) => ({
      publisher, articles: articles ?? [], synced, status: failed ? (synced ? 'stale' : 'unavailable') : 'ready',
    })) }
  }

  async function update(force = false) {
    const now = clock()
    await Promise.all([...sources].map(async ([publisher, source]) => {
      if (source.pending) return source.pending
      const wait = force ? manualCooldown : source.failed ? retryAfter : freshFor
      if (source.attempted !== undefined && now - source.attempted < wait) return
      source.attempted = now
      source.pending = (async () => {
        try {
          const signal = AbortSignal.timeout(12_000)
          const articles = await source.load(request, signal, now)
          source.articles = unique(articles)
          source.synced = clock()
          source.failed = false
        } catch (error) {
          source.failed = true
          onFailure?.(publisher, error)
        }
      })()
      try { await source.pending } finally { source.pending = undefined }
    }))
    return snapshot()
  }
  return { update }
}
