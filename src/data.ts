import Dexie, { liveQuery, type EntityTable } from 'dexie'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { examples } from './examples'
import publisherInfo from '../shared/publishers.json'

export const levels = ['初级', '中级', '高级'] as const
export const mastery = ['未掌握', '学习中', '已掌握'] as const
export const themes = ['light', 'sepia', 'dark'] as const
export const ratings = ['再来一次', '困难', '记得', '很简单'] as const

const text = (max: number) => z.string().max(max)
const nonempty = (max: number) => text(max).min(1)
const timestamp = z.number().int().min(0).max(8.64e15)
const sourceUrl = z.url({ protocol: /^https?$/ }).max(2048)
const id = nonempty(200)
export type PublisherId = keyof typeof publisherInfo
export const publisherIds = Object.keys(publisherInfo) as PublisherId[]
const externalSchema = z.object({
  publisher: z.enum(publisherIds), excerpt: z.boolean().optional(), saved: z.boolean().optional(),
  image: sourceUrl.optional(), audio: sourceUrl.optional(),
})
const articleSchema = z.object({
  id, title: nonempty(300), paragraphs: z.array(nonempty(150000)).min(1).max(1500),
  category: nonempty(60), level: z.enum(levels), summary: text(500), original: z.boolean(),
  cover: z.number().int().min(0).max(4).optional(), source: sourceUrl.optional(), author: text(200).optional(),
  image: sourceUrl.optional(), imageAlt: text(300).optional(), imageCredit: text(300).optional(),
  published: text(120).optional(), created: timestamp, external: externalSchema.optional(),
})
const progressSchema = z.object({
  articleId: id, paragraph: z.number().int().min(0), percent: z.number().min(0).max(100),
  offset: z.number().min(0).max(1).optional(), lastRead: timestamp, completed: z.boolean(),
})
const wordSchema = z.object({
  id, term: nonempty(100), articleId: id, paragraph: z.number().int().min(0), context: text(4000),
  created: timestamp, note: text(2000), status: z.enum(mastery), due: timestamp, interval: z.number().min(0).max(365),
  reviews: z.number().int().min(0), streak: z.number().int().min(0), lastResult: z.enum(ratings).optional(),
})
const noteSchema = z.object({
  id, articleId: id, quote: nonempty(6000), note: text(2000), start: z.number().int().min(0),
  end: z.number().int().min(1), paragraph: z.number().int().min(0), lastParagraph: z.number().int().min(0),
  created: timestamp,
})
const eventSchema = z.object({
  id, type: z.enum(['read', 'review']), articleId: id.optional(), label: nonempty(300), at: timestamp,
  amount: z.number().int().min(0), result: z.enum(ratings).optional(),
})
const preferencesSchema = z.object({
  id: z.literal('reader'), fontSize: z.number().int().min(16).max(32), lineHeight: z.number().min(1.4).max(2.4),
  width: z.number().int().min(500).max(850), theme: z.enum(themes), speed: z.number().min(0.5).max(1.75),
  voice: text(300),
})
const subscriptionSchema = z.object({ id, url: sourceUrl, title: nonempty(300), created: timestamp })

export type Article = z.infer<typeof articleSchema>
export type Progress = z.infer<typeof progressSchema>
export type Word = z.infer<typeof wordSchema>
export type Note = z.infer<typeof noteSchema>
export type StudyEvent = z.infer<typeof eventSchema>
export type Preferences = z.infer<typeof preferencesSchema>
export type Rating = typeof ratings[number]
export type Definition = { pos: string; definition: string; translations: string[] }
export type Dictionary = { word: string; ipa?: string; definitions: Definition[]; source?: string; offline?: boolean }
export type FeedCache = { publisher: PublisherId; articles: Article[]; synced: number }
export type Subscription = z.infer<typeof subscriptionSchema>
export type DailyEdition = { id: 'daily'; day: string; article: Article; shown: string[]; recent?: string[] }

export const defaults: Preferences = {
  id: 'reader', fontSize: 21, lineHeight: 1.8, width: 690, theme: 'light', speed: 1, voice: '',
}

export function createDatabase(name = 'LinguaFlow') {
  const database = new Dexie(name) as Dexie & {
    articles: EntityTable<Article, 'id'>
    progress: EntityTable<Progress, 'articleId'>
    words: EntityTable<Word, 'id'>
    notes: EntityTable<Note, 'id'>
    events: EntityTable<StudyEvent, 'id'>
    preferences: EntityTable<Preferences, 'id'>
    dictionary: EntityTable<Dictionary & { cachedAt: number }, 'word'>
    feeds: EntityTable<FeedCache, 'publisher'>
    editions: EntityTable<DailyEdition, 'id'>
    catalog: EntityTable<Article, 'id'>
    catalogSync: EntityTable<{ id: 'catalog'; cursor: string }, 'id'>
    subscriptions: EntityTable<Subscription, 'id'>
  }
  database.version(1).stores({
    articles: 'id', progress: 'articleId,lastRead', words: 'id,articleId,due',
    notes: 'id,articleId', events: 'id,at,type', preferences: 'id', dictionary: 'word',
  })
  database.version(2).stores({ feeds: 'publisher', editions: 'id' })
  database.version(3).stores({ catalog: 'id', catalogSync: 'id', subscriptions: 'id' }).upgrade(async (transaction) => {
    const feeds: FeedCache[] = await transaction.table('feeds').toArray()
    const articles = feeds.flatMap((feed) => feed.articles)
    if (articles.length) await transaction.table('catalog').bulkPut(articles)
  })
  return database
}

export const db = createDatabase()

export function useLocal<T>(query: () => Promise<T>, deps: unknown[], initial: T) {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    const subscription = liveQuery(query).subscribe({ next: setValue, error: (error) => {
      window.dispatchEvent(new CustomEvent('storage-error', { detail: error }))
    } })
    return () => subscription.unsubscribe()
    // Query dependencies are supplied by the caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}

export function allArticles(imported: Article[]) {
  const overrides = new Map(imported.map((item) => [item.id, item]))
  return [...examples.map((article) => overrides.get(article.id) ?? article), ...imported.filter((item) => !item.original)]
}

export function libraryArticles(articles: Article[]) {
  return articles.filter((article) => !article.external || article.external.saved)
}

export function openExternalArticle(article: Article, saved?: boolean, database = db) {
  if (!article.external) throw new Error('缺少外刊来源。')
  const external = article.external
  return database.transaction('rw', database.articles, async () => {
    const existing = await database.articles.get(article.id)
    if (existing && (saved === undefined || existing.external?.saved === saved)) return existing
    const snapshot = { ...(existing ?? article), external: { ...(existing?.external ?? external), saved } }
    await database.articles.put(snapshot)
    return snapshot
  })
}

export function wordCount(value: string) {
  return value.match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g)?.length ?? 0
}

export function estimateDifficulty(paragraphs: string[]) {
  const value = paragraphs.join('\n')
  const words = value.match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g) ?? []
  const sentences = value.split(/[.!?]+(?:\s|$)|\n/).filter((line) => wordCount(line) > 0).length
  const average = words.length / Math.max(1, sentences)
  const long = words.filter((word) => word.length >= 8).length / Math.max(1, words.length)
  const score = (average >= 22 ? 2 : average >= 14 ? 1 : 0) +
    (long >= 0.20 ? 2 : long >= 0.11 ? 1 : 0) + (words.length >= 650 ? 1 : 0)
  return { level: score >= 3 ? levels[2] : score >= 1 ? levels[1] : levels[0],
    words: words.length, average: Math.round(average * 10) / 10, long: Math.round(long * 100) }
}

export function parsePlain(input: string, markdown = false) {
  if (input.length > 150000) throw new Error('正文最多 150,000 个字符，请分篇导入。')
  const normalized = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  let title = ''
  let body = normalized
  if (markdown) {
    const heading = normalized.match(/^#\s+([^\n]+)\n?/)
    title = heading?.[1]?.trim() ?? ''
    if (heading) body = normalized.slice(heading[0].length)
    body = body.replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/^```[^\n]*$/gm, '').replace(/^>\s?/gm, '').replace(/<[^>]*>/g, '')
  }
  const paragraphs = body.split(/\n[ \t]*\n+/).map((block) => block.replace(/[ \t]*\n[ \t]*/g, ' ').trim()).filter(Boolean)
  if (!paragraphs.length || paragraphs.length > 1500) throw new Error('请提供有效正文，最多 1,500 段。')
  return { title, paragraphs }
}

export function normalizeTerm(term: string) {
  return term.toLowerCase().trim().replace(/[’]/g, "'").replace(/^[^a-z]+|[^a-z]+$/g, '').replace(/\s+/g, ' ')
}

export function dateKey(value: Date | number) {
  const date = new Date(value)
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function streakDays(events: StudyEvent[], now = new Date()) {
  const dates = new Set(events.map((event) => dateKey(event.at)))
  const day = new Date(now)
  if (!dates.has(dateKey(day))) day.setDate(day.getDate() - 1)
  let count = 0
  while (dates.has(dateKey(day))) {
    count += 1
    day.setDate(day.getDate() - 1)
  }
  return count
}

export function schedule(word: Word, rating: Rating, now = Date.now()): Word {
  const failed = rating === '再来一次'
  const interval = failed ? 0 : Math.min(365, Math.max(
    rating === '很简单' ? 4 : rating === '记得' ? 2 : 1,
    Math.round(word.interval * (rating === '很简单' ? 2.8 : rating === '记得' ? 2 : 1.2)),
  ))
  const due = new Date(now)
  if (failed) due.setMinutes(due.getMinutes() + 10)
  else due.setDate(due.getDate() + interval)
  const streak = failed ? 0 : word.streak + 1
  return { ...word, interval, due: +due, streak, reviews: word.reviews + 1, lastResult: rating,
    status: failed ? '未掌握' : streak >= 3 && interval >= 7 ? '已掌握' : '学习中' }
}

export function saveProgress(progress: Progress, database = db) {
  return database.transaction('rw', database.progress, async () => {
    const previous = await database.progress.get(progress.articleId)
    await database.progress.put({ ...progress, completed: previous?.completed ?? false })
  })
}

export function finishArticle(article: Article, position: Progress, database = db) {
  return database.transaction('rw', database.progress, database.events, async () => {
    await database.progress.put({ ...position, completed: true, lastRead: Date.now() })
    const eventId = 'read:' + article.id
    if (await database.events.get(eventId)) return
    await database.events.add({ id: eventId, type: 'read', articleId: article.id, label: article.title,
      at: Date.now(), amount: wordCount(article.paragraphs.join(' ')) })
  })
}

export function recordReview(wordId: string, rating: Rating, database = db, now = Date.now()) {
  return database.transaction('rw', database.words, database.events, async () => {
    const word = await database.words.get(wordId)
    if (!word || word.due > now) return undefined
    const updated = schedule(word, rating, now)
    await database.words.put(updated)
    await database.events.add({ id: crypto.randomUUID(), type: 'review', label: word.term,
      articleId: word.articleId, at: now, amount: 1, result: rating })
    return updated
  })
}

export function deleteArticle(article: Article, database = db) {
  if (article.original) throw new Error('原创示例不能删除。')
  return database.transaction('rw', [database.articles, database.progress, database.words, database.notes, database.editions], async () => {
    await database.articles.delete(article.id)
    await database.progress.delete(article.id)
    await database.words.where('articleId').equals(article.id).delete()
    await database.notes.where('articleId').equals(article.id).delete()
    if ((await database.editions.get('daily'))?.article.id === article.id) await database.editions.delete('daily')
  })
}

const backupSchema = z.object({
  format: z.literal('linguaflow'), version: z.literal(1), exported: timestamp,
  articles: z.array(articleSchema).max(10000), progress: z.array(progressSchema).max(10000),
  words: z.array(wordSchema).max(50000), notes: z.array(noteSchema).max(50000),
  events: z.array(eventSchema).max(100000), preferences: z.array(preferencesSchema).max(1),
  subscriptions: z.array(subscriptionSchema).max(100).optional(),
})
export type Backup = z.infer<typeof backupSchema>

export function parseBackup(input: string) {
  if (input.length > 15_000_000) throw new Error('备份文件过大。')
  let raw: unknown
  try { raw = JSON.parse(input) } catch { throw new Error('文件不是有效的 JSON。') }
  const result = backupSchema.safeParse(raw)
  if (!result.success) throw new Error('备份版本或数据格式不受支持。')
  const data = result.data
  const sampleIds = new Set(examples.map((article) => article.id))
  const articles = new Map(allArticles(data.articles).map((article) => [article.id, article]))
  const collections = [data.articles, data.words, data.notes, data.events, data.subscriptions ?? []]
  if (collections.some((items) => new Set(items.map((item) => item.id)).size !== items.length) ||
      new Set(data.progress.map((item) => item.articleId)).size !== data.progress.length ||
      data.articles.some((article) => sampleIds.has(article.id) !== article.original) ||
      [...data.progress, ...data.words, ...data.notes].some((item) => !articles.get(item.articleId)?.paragraphs[item.paragraph]) ||
      data.notes.some((note) => {
        const paragraphs = articles.get(note.articleId)?.paragraphs
        if (!paragraphs || note.paragraph > note.lastParagraph || !paragraphs[note.lastParagraph]) return true
        return note.start >= paragraphs[note.paragraph].length || note.end > paragraphs[note.lastParagraph].length ||
          (note.paragraph === note.lastParagraph && note.start >= note.end)
      })) throw new Error('备份包含重复记录或无效的原文位置。')
  return data
}

export function exportBackup(database = db): Promise<Backup> {
  const { articles, progress, words, notes, events, preferences, subscriptions } = database
  return database.transaction('r', [articles, progress, words, notes, events, preferences, subscriptions], async () => ({
    format: 'linguaflow', version: 1, exported: Date.now(),
    articles: await articles.toArray(), progress: await progress.toArray(), words: await words.toArray(),
    notes: await notes.toArray(), events: await events.toArray(), preferences: await preferences.toArray(),
    subscriptions: await subscriptions.toArray(),
  }))
}

export function restoreBackup(data: Backup, database = db) {
  const { articles, progress, words, notes, events, preferences, editions, subscriptions } = database
  return database.transaction('rw', [articles, progress, words, notes, events, preferences, editions, subscriptions], async () => {
    await Promise.all([articles.clear(), progress.clear(), words.clear(), notes.clear(), events.clear(), preferences.clear(), editions.clear(),
      ...(data.subscriptions ? [subscriptions.clear()] : [])])
    await Promise.all([articles.bulkPut(data.articles), progress.bulkPut(data.progress), words.bulkPut(data.words),
      notes.bulkPut(data.notes), events.bulkPut(data.events), preferences.bulkPut(data.preferences),
      ...(data.subscriptions ? [subscriptions.bulkPut(data.subscriptions)] : [])])
  })
}
