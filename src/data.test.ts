import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, dateKey, estimateDifficulty, exportBackup, finishArticle, libraryArticles, normalizeTerm, openExternalArticle, parseBackup, parsePlain, recordReview, restoreBackup, saveProgress, schedule, streakDays, type Article, type Word } from './data'
import { examples } from './examples'
import { rankArticles, setDailyEdition } from './recommendations'

const now = new Date(2026, 10, 16, 12).getTime()
const word: Word = { id: 'refuge', term: 'refuge', articleId: examples[0].id, paragraph: 2,
  context: 'A small refuge may matter.', status: '未掌握', note: '', due: now, interval: 0, created: now, reviews: 0, streak: 0 }
const position = { articleId: examples[0].id, paragraph: 2, percent: 45, completed: false, lastRead: now }
const names: ReturnType<typeof createDatabase>[] = []
function newDatabase() {
  const database = createDatabase('test-' + crypto.randomUUID())
  names.push(database)
  return database
}
afterEach(async () => { for (const database of names.splice(0)) await database.delete() })

describe('间隔重复与日期', () => {
  it('四种反馈生成不同的真实下次到期时间', () => {
    const feedback = ['再来一次', '困难', '记得', '很简单'] as const
    const results = feedback.map((rating) => schedule(word, rating, now))
    expect(results[0].due - now).toBe(10 * 60_000)
    expect(results.map((result) => result.interval)).toEqual([0, 1, 2, 4])
    expect(results.slice(1).map((result) => dateKey(result.due))).toEqual(['2026-11-17', '2026-11-18', '2026-11-20'])
    expect(results.map((result) => result.lastResult)).toEqual(feedback)
    const mastered = schedule(schedule(schedule(word, '很简单', now), '很简单', now), '很简单', now)
    expect(mastered.status).toBe('已掌握')
    expect(schedule(mastered, '再来一次', now).status).toBe('未掌握')
  })

  it('原子记录反馈并拒绝同一张卡片的并发重复评分', async () => {
    const database = newDatabase()
    await database.words.add(word)
    const results = await Promise.all([recordReview(word.id, '记得', database, now), recordReview(word.id, '记得', database, now)])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await database.events.count()).toBe(1)
    expect((await database.words.get(word.id))?.due).toBeGreaterThan(now)
  })

  it('按浏览器本地日期去重并计算连续天数', () => {
    const events = [15, 15, 14, 10].map((day, index) => ({
      id: String(index), at: +new Date(2026, 10, day, 23), type: 'read' as const, label: 'Test', amount: 10,
    }))
    expect(streakDays(events, new Date(now))).toBe(2)
    expect(streakDays(events, new Date(2026, 10, 18))).toBe(0)
  })
})

describe('外刊与每日推荐', () => {
  const external: Article = { ...examples[2], id: 'external-nasa-test', original: false, source: 'https://www.nasa.gov/news-release/test/',
    external: { publisher: 'nasa' }, title: 'An external article' }

  it('原位迁移旧 IndexedDB 并保留已有单词与进度', async () => {
    const database = newDatabase()
    const old = new Dexie(database.name)
    old.version(1).stores({
      articles: 'id', progress: 'articleId,lastRead', words: 'id,articleId,due',
      notes: 'id,articleId', events: 'id,at,type', preferences: 'id', dictionary: 'word',
    })
    await old.table('words').add(word)
    await old.table('progress').add(position)
    old.close()
    expect(await database.words.get(word.id)).toEqual(word)
    expect(await database.progress.get(position.articleId)).toEqual(position)
    expect(await database.feeds.count()).toBe(0)
  })

  it('打开冻结外刊正文，取消收藏保留学习数据，跨备份恢复来源与原文', async () => {
    const database = newDatabase()
    const first = await openExternalArticle(external, undefined, database)
    expect(libraryArticles([first])).toHaveLength(0)
    const changed = { ...external, title: 'Changed online', paragraphs: ['A new page.'] }
    const saved = await openExternalArticle(changed, true, database)
    expect(libraryArticles([saved])).toHaveLength(1)
    const notes = { id: 'annotation', articleId: external.id, paragraph: 0, lastParagraph: 0,
      start: 0, end: 7, quote: external.paragraphs[0].slice(0, 7), note: '备注', created: now }
    await database.notes.add(notes)
    await database.words.add({ ...word, articleId: external.id, paragraph: 0 })
    await saveProgress({ ...position, articleId: external.id }, database)
    await openExternalArticle(changed, false, database)
    database.close()
    await database.open()
    const backup = parseBackup(JSON.stringify(await exportBackup(database)))
    const target = newDatabase()
    await restoreBackup(backup, target)
    expect(await target.articles.get(external.id)).toMatchObject({ title: external.title, paragraphs: external.paragraphs,
      source: external.source, external: { publisher: 'nasa', saved: false } })
    expect(await target.notes.get(notes.id)).toEqual(notes)
    expect((await target.words.get(word.id))?.articleId).toBe(external.id)
    expect((await target.progress.get(external.id))?.percent).toBe(45)
  })

  it('推荐根据词汇和主题调整，并发与重复加载保留当天选题', async () => {
    const database = newDatabase()
    const good = { ...external, id: 'external-nasa-word', paragraphs: ['We took refuge under a rocky ledge.'] }
    const similar = { ...external, id: 'external-nasa-unrelated', paragraphs: ['There are rocks on the coast.'] }
    const ambiguous = { ...external, id: 'external-nasa-partial', paragraphs: ['The refugees had finally found a home.'] }
    const history = [examples[0], similar, good, ambiguous]
    const day = '2026-12-04'
    const ranked = rankArticles([examples[0], similar, good, ambiguous], history, [], [word], day)
    expect(ranked[0].article.id).toBe(good.id)
    expect(ranked.find(({ article }) => article.id === ambiguous.id)?.matches).toEqual([])
    const city = { ...similar, id: 'external-nasa-city', category: examples[0].category }
    const cityHistory = { ...position, completed: true }
    expect(rankArticles([similar, city], [examples[0]], [cityHistory], [], day)[0].article.id).toBe(city.id)
    const [first, same] = await Promise.all([setDailyEdition(day, ranked, [], undefined, database),
      setDailyEdition(day, [...ranked].reverse(), [], undefined, database)])
    expect(first?.article.id).toBe(same?.article.id)
    expect(first?.article.id).toBe(good.id)
    const tomorrow = await setDailyEdition('2026-12-05', ranked, [], undefined, database)
    expect(tomorrow?.article.id).not.toBe(first?.article.id)
    const done = await setDailyEdition('2026-12-05', ranked,
      [{ ...position, articleId: tomorrow!.article.id, completed: true }], tomorrow?.article.id, database)
    expect(done?.shown).toHaveLength(2)
  })
})

describe('导入、阅读和备份', () => {
  it('解析纯文本与 Markdown 并解释难度', () => {
    expect(parsePlain('One line.\r\n\r\nAnother line.').paragraphs).toEqual(['One line.', 'Another line.'])
    expect(parsePlain('# Test\n\n**A word** and [a link](https://example.com).', true)).toEqual({
      title: 'Test', paragraphs: ['A word and a link.'],
    })
    expect(estimateDifficulty(['A dog ran. Its feet were wet.']).level).toBe('初级')
    const hard = estimateDifficulty([('Interpretation, interdependence and disproportionate classification demand extraordinary, systematic investigation while experimental approximations introduce methodological inconsistencies and consequential distortions into scientific observations. ').repeat(10)])
    expect(hard.level).toBe('高级')
    expect(hard.long).toBeGreaterThan(20)
    expect(normalizeTerm(' “Courier,” ')).toBe('courier')
  })

  it('重新打开 IndexedDB 后保留位置且完成只计一次', async () => {
    const database = newDatabase()
    await saveProgress(position, database)
    await Promise.all([finishArticle(examples[0], position, database), finishArticle(examples[0], position, database)])
    await saveProgress({ ...position, offset: 0.25 }, database)
    database.close()
    await database.open()
    expect(await database.progress.get(position.articleId)).toMatchObject({ ...position, completed: true, offset: 0.25 })
    expect(await database.events.count()).toBe(1)
  })

  it('跨空库恢复文章、词汇、进度、笔记、统计，不接纳密钥或无效位置', async () => {
    const origin = newDatabase()
    const target = newDatabase()
    const article: Article = { ...examples[1], id: 'imported', original: false }
    await origin.articles.add(article)
    await origin.words.add({ ...word, articleId: article.id })
    await origin.notes.add({ id: 'note', articleId: article.id, paragraph: 0, lastParagraph: 0,
      start: 0, end: 11, quote: 'Last Sunday', note: '开头', created: now })
    await finishArticle(article, { ...position, articleId: article.id }, origin)
    await recordReview(word.id, '很简单', origin, now)
    const exported = await exportBackup(origin)
    const backup = parseBackup(JSON.stringify({ ...exported, apiKey: 'excluded' }))
    expect(backup).not.toHaveProperty('apiKey')
    await restoreBackup(backup, target)
    expect((await exportBackup(target))).toMatchObject({
      articles: exported.articles, progress: exported.progress, words: exported.words, notes: exported.notes, events: exported.events,
    })
    expect(() => parseBackup(JSON.stringify({ ...backup, notes: [{ ...backup.notes[0], end: 50000 }] }))).toThrow()
  })
})
