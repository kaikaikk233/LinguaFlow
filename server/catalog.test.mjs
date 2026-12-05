import { mkdtemp, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { createApi } from './api.mjs'
import { createCatalog } from './catalog.mjs'

function article(id, paragraphCount = 7) {
  return {
    id: 'external-nasa-' + id, publisher: 'nasa', title: 'The Journal · ' + id,
    source: 'https://www.nasa.gov/news-release/' + id + '/',
    category: '科学', published: '2026-11-21',
    paragraphs: Array.from({ length: paragraphCount }, (_, i) =>
      'The ' + id + ' expedition followed a line of stones that marked the edge of the first settlement. In the following section of the report, the group compares the patterns before and after the most recent storm. Section ' + i + '.'),
  }
}

it('adds pages incrementally, deduplicates and restores complete entries and cursors on restart', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'linguaflow-catalog-'))
  const file = join(folder, 'catalog.json')
  let now = 1000
  const a = article('dawn')
  const duplicate = { ...a, id: 'also-dawn', source: a.source + '?utm_source=rss', title: 'Another title' }
  const short = article('short', 1)
  const copied = { ...a, id: 'copy', source: 'https://www.nasa.gov/news-release/copy/', title: 'Copied paragraphs' }
  const b = article('dusk')
  const read = vi.fn().mockResolvedValueOnce([a, short]).mockResolvedValueOnce([duplicate, copied, b])
  const adapters = { nasa: { read, pages: 2 } }
  const c = createCatalog({ file, adapters, clock: () => now })
  try {
    expect((await c.snapshot()).total).toBe(0)
    await c.tick()
    await c.flush()
    const initial = await c.snapshot()
    expect(initial.sources[0].articles.map((item) => item.id)).toEqual([a.id])
    now += 1000
    await c.tick()
    await c.flush()
    const fresh = await c.snapshot(initial.cursor)
    expect(fresh.total).toBe(2)
    expect(fresh.sources[0].articles.map((item) => item.id)).toEqual([b.id])
    expect(read.mock.calls.map((call) => call[3])).toEqual([0, 1])
    const restarted = createCatalog({ file, adapters, clock: () => now })
    const api = createApi({ catalog: restarted })
    const saved = await api.request('/api/discover/article/' + a.id)
    expect(await saved.json()).toMatchObject({ paragraphs: a.paragraphs, collected: 1000 })
    expect((await restarted.snapshot(fresh.cursor)).sources[0].articles).toEqual([])
    await restarted.tick()
    await restarted.flush()
    expect(read).toHaveBeenCalledTimes(2)
    restarted.stop()
  } finally {
    c.stop()
    await c.flush()
    await rm(file, { force: true })
    await rm(file + '.tmp', { force: true })
    await rmdir(folder)
  }
})

it('returns bounded incremental pages without skipping catalog entries', async () => {
  const batch = Array.from({ length: 50 }, (_, index) => article('story-' + index))
  const c = createCatalog({ adapters: { nasa: { read: async () => batch, pages: 1 } } })
  await c.tick()
  await c.flush()
  const first = await c.snapshot()
  expect(first.sources[0].articles).toHaveLength(40)
  expect(first.more).toBe(true)
  const last = await c.snapshot(first.cursor)
  expect(last.sources[0].articles.map((item) => item.id)).toEqual(batch.slice(40).map((item) => item.id))
  expect(last.more).toBe(false)
})

it('coalesces refresh and preserves old articles when a publisher is unavailable', async () => {
  let now = 100_000
  const first = article('morning')
  const second = article('night')
  const read = vi.fn().mockResolvedValueOnce([first]).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce([second])
  const c = createCatalog({ adapters: { nasa: { read, pages: 1 } }, clock: () => now, onFailure: () => {} })
  await Promise.all([c.tick(), c.tick()])
  await c.flush()
  expect(read).toHaveBeenCalledTimes(1)
  now += 61_000
  await Promise.all([c.refresh(), c.refresh()])
  await c.flush()
  expect(read).toHaveBeenCalledTimes(2)
  expect((await c.snapshot()).sources[0]).toMatchObject({ status: 'stale', articles: [expect.objectContaining({ id: first.id })] })
  now += 20_001
  await c.tick()
  await c.flush()
  expect((await c.snapshot()).total).toBe(2)
})
