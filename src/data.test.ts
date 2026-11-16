import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, dateKey, estimateDifficulty, exportBackup, finishArticle, normalizeTerm, parseBackup, parsePlain, recordReview, restoreBackup, saveProgress, schedule, streakDays, type Article, type Word } from './data'
import { examples } from './examples'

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
