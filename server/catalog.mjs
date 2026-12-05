import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { dirname } from 'node:path'
import { publisherRequest } from './network.mjs'
import { catalogSources } from './catalog-sources.mjs'
import { summary } from './publishers.mjs'

const targetSize = 425
const maxSize = 480
const perSource = 120
const latestInterval = 6 * 60 * 60_000
const tickInterval = 2500
const parallelSources = 3
const pageSize = 40

export function canonicalAddress(value) {
  try {
    const url = new URL(value)
    const path = url.pathname.replace(/\/+$/, '') || '/'
    return url.hostname.toLowerCase().replace(/^www\./, '') + path
  } catch { return undefined }
}

const normalized = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const digest = (text) => createHash('sha256').update(text).digest('hex')
const articleWords = (paragraphs) => paragraphs.join(' ').match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)?.length ?? 0

function candidate(article, now) {
  if (typeof article.title !== 'string' || !article.title.trim() || !Array.isArray(article.paragraphs) ||
      !article.paragraphs.every((paragraph) => typeof paragraph === 'string')) return undefined
  const words = articleWords(article.paragraphs)
  if (words < (article.excerpt ? 65 : 145) || article.paragraphs.length < 2 || words > 18000) return undefined
  if (/^(?:subscribe|home|about us|page not found|access denied)\b/i.test(article.title)) return undefined
  const address = canonicalAddress(article.source)
  if (!address) return undefined
  return { address, title: normalized(article.title), hash: digest(normalized(article.paragraphs.join(' '))),
    words, collected: now, article: { ...article, collected: now } }
}

export function createCatalog({ file, adapters = catalogSources, request = publisherRequest, clock = Date.now,
  onFailure = (publisher, error) => console.warn('外刊更新失败 [%s] %s', publisher, error?.message ?? 'unknown') } = {}) {
  const states = new Map(Object.entries(adapters).map(([publisher, adapter]) => [publisher, {
    ...adapter, page: 0, latestAt: 0, synced: 0, failures: 0, retryAt: 0, attempted: 0, pending: undefined,
  }]))
  const rows = new Map()
  let generation = randomUUID()
  let revision = 0
  let lastUpdate = 0
  let lastManual = -Infinity
  let queue = Promise.resolve()
  let rotation = 0
  let timer
  let active = true

  const ready = file ? readFile(file, 'utf8').then((value) => {
    const snapshot = JSON.parse(value)
    if (snapshot.format !== 1 || !Array.isArray(snapshot.rows)) return
    generation = snapshot.generation
    revision = snapshot.revision
    lastUpdate = snapshot.lastUpdate
    for (const row of snapshot.rows) {
      if (!states.has(row.article.publisher)) continue
      row.article.summary = summary(row.article.summary, row.article.paragraphs[0])
      rows.set(row.article.id, row)
    }
    for (const [publisher, cursor] of Object.entries(snapshot.cursors ?? {})) {
      const state = states.get(publisher)
      if (state) Object.assign(state, { page: cursor.page, latestAt: cursor.latestAt, synced: cursor.synced })
    }
  }).catch((error) => { if (error.code !== 'ENOENT') onFailure('内容池存档', error) }) : Promise.resolve()

  function persist() {
    if (!file) return
    queue = queue.then(async () => {
      const cursors = Object.fromEntries([...states].map(([publisher, { page, latestAt, synced }]) =>
        [publisher, { page, latestAt, synced }]))
      const snapshot = JSON.stringify({ format: 1, generation, revision, lastUpdate, cursors, rows: [...rows.values()] })
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file + '.tmp', snapshot, 'utf8')
      await rename(file + '.tmp', file)
    }).catch((error) => onFailure('内容池存档', error))
  }

  function merge(articles, now) {
    if (!articles.length) return
    const addresses = new Map([...rows.values()].map((row) => [row.address, row]))
    const hashes = new Set([...rows.values()].map((row) => row.hash))
    const titles = new Set([...rows.values()].map((row) => row.article.publisher + '/' + row.title))
    for (const article of articles) {
      const next = candidate(article, now)
      if (!next) continue
      const previous = rows.get(article.id) ?? addresses.get(next.address)
      if (previous) {
        if (article.image && article.image !== previous.article.image) {
          previous.article = { ...previous.article, image: article.image, imageAlt: article.imageAlt, imageCredit: article.imageCredit }
          previous.sequence = ++revision
        }
        continue
      }
      const title = article.publisher + '/' + next.title
      if (hashes.has(next.hash) || titles.has(title)) continue
      const row = { ...next, sequence: ++revision }
      rows.set(article.id, row)
      addresses.set(next.address, row)
      hashes.add(next.hash)
      titles.add(title)
      lastUpdate = now
    }
    const score = (row) => {
      const published = Date.parse(row.article.published)
      const age = Math.max(0, (now - (Number.isFinite(published) && !row.article.excerpt ? published : row.collected)) / 86_400_000)
      const stale = Math.max(0, age - 30) * 0.018
      return Math.min(row.words / 180, 6) - stale + (row.article.image ? 0.25 : 0)
    }
    const ordered = [...rows.values()].sort((a, b) => score(b) - score(a) || b.collected - a.collected)
    const counts = new Map()
    for (const row of ordered) {
      const publisher = row.article.publisher
      const count = (counts.get(publisher) ?? 0) + 1
      counts.set(publisher, count)
      if (count > perSource) { rows.delete(row.article.id); revision++ }
    }
    const sizeByPublisher = new Map()
    for (const row of rows.values()) sizeByPublisher.set(row.article.publisher, (sizeByPublisher.get(row.article.publisher) ?? 0) + 1)
    // Trim lower-ranked entries while retaining a floor for each represented source.
    for (const row of ordered.reverse()) {
      if (rows.size <= maxSize) break
      const publisher = row.article.publisher
      if (rows.has(row.article.id) && sizeByPublisher.get(publisher) > 35) {
        rows.delete(row.article.id); sizeByPublisher.set(publisher, sizeByPublisher.get(publisher) - 1); revision++
      }
    }
  }

  async function run(publisher, state, latest) {
    const page = latest ? 0 : state.page
    state.attempted = clock()
    try {
      const batch = await state.read(request, AbortSignal.timeout(23_000), clock(), page)
      merge(batch, clock())
      if (latest) state.latestAt = clock()
      state.page = Math.max(state.page, page + 1)
      state.synced = clock()
      state.retryAt = 0
      state.failures = 0
      persist()
    } catch (error) {
      state.failures++
      state.retryAt = clock() + Math.min(15 * 60_000, 20_000 * 2 ** (state.failures - 1))
      onFailure(publisher, error)
      if (!latest && state.failures >= 3) {
        state.page = page + 1
        state.failures = 0
        persist()
      }
    }
  }

  async function tick() {
    await ready
    if (!active) return
    const all = [...states]
    let available = parallelSources - all.filter(([, state]) => state.pending).length
    const now = clock()
    const counts = new Map()
    for (const { article } of rows.values()) counts.set(article.publisher, (counts.get(article.publisher) ?? 0) + 1)
    for (const [publisher, state] of [...all.slice(rotation), ...all.slice(0, rotation)]) {
      if (!available) break
      if (state.pending || now < state.retryAt) continue
      const latest = !state.latestAt || now - state.latestAt >= latestInterval
      const grow = rows.size < targetSize && state.page < state.pages && (counts.get(publisher) ?? 0) < perSource
      if (!latest && !grow) continue
      available--
      rotation = (all.findIndex(([id]) => id === publisher) + 1) % all.length
      state.pending = run(publisher, state, latest).finally(() => { state.pending = undefined })
    }
  }

  function start() {
    if (timer) return
    active = true
    void tick()
    timer = setInterval(() => void tick(), tickInterval)
    timer.unref()
  }

  async function refresh() {
    await ready
    if (clock() - lastManual >= 60_000) {
      lastManual = clock()
      for (const state of states.values()) {
        if (!state.pending && clock() - state.attempted >= 60_000) { state.latestAt = 0; state.retryAt = 0 }
      }
      await tick()
    }
  }

  async function snapshot(cursor) {
    await ready
    const [epoch, marker] = (cursor ?? '').split(':')
    const value = Number(marker)
    const after = epoch === generation && Number.isSafeInteger(value) && value >= 0 && value <= revision ? value : -1
    const page = [...rows.values()].filter((row) => row.sequence > after).sort((a, b) => a.sequence - b.sequence).slice(0, pageSize)
    const end = page.length === pageSize ? page[page.length - 1].sequence : revision
    const updating = [...states.values()].some((state) => state.pending)
    const counts = new Map()
    for (const { article } of rows.values()) counts.set(article.publisher, (counts.get(article.publisher) ?? 0) + 1)
    const filling = rows.size < targetSize && [...states].some(([publisher, state]) =>
      state.page < state.pages && state.failures < 3 && (counts.get(publisher) ?? 0) < perSource)
    return { cursor: generation + ':' + end, more: end < revision, total: rows.size, updated: lastUpdate, updating, filling,
      ids: after < revision ? [...rows.keys()] : undefined,
      sources: [...states].map(([publisher, state]) => ({
        publisher, articles: page.flatMap((row) => row.article.publisher === publisher ? [row.article] : []), synced: state.synced,
        status: state.pending ? 'pending' : state.failures ? (state.synced ? 'stale' : 'unavailable') : state.synced ? 'ready' : 'pending',
      })) }
  }

  return {
    start, tick, refresh, snapshot, ready,
    async article(id) { await ready; return rows.get(id)?.article },
    async flush() { await Promise.all([...states.values()].map((state) => state.pending)); await queue },
    stop() { active = false; clearInterval(timer); timer = undefined },
  }
}
