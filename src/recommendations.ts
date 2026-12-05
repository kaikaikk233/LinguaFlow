import { db, levels, type Article, type DailyEdition, type Progress, type Word } from './data'
import { readingMinutes } from './external-content'

const dayLength = 86_400_000
function dailyOrder(value: string) {
  let hash = 2166136261
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return (hash >>> 0) / 4294967296
}

export type RankedArticle = { article: Article; matches: string[]; score: number }

export function rankArticles(candidates: Article[], history: Article[], progress: Progress[], words: Word[], day: string): RankedArticle[] {
  const sourceById = new Map(history.map((article) => [article.id, article]))
  const progressById = new Map(progress.map((item) => [item.articleId, item]))
  const topics = new Map<string, number>()
  let weightedLevel = 0
  let weights = 0
  const recent = [...progress].sort((a, b) => b.lastRead - a.lastRead).slice(0, 20)
  recent.forEach((item, index) => {
    const article = sourceById.get(item.articleId)
    if (!article || (!item.completed && item.percent < 5)) return
    const weight = (item.completed ? 1 : 0.55) / (1 + index / 5)
    topics.set(article.category, (topics.get(article.category) ?? 0) + weight)
    weights += weight
    weightedLevel += weight * levels.indexOf(article.level)
  })
  const preferredLevel = weights ? weightedLevel / weights : 0.85
  const learning = [...words].sort((a, b) => b.created - a.created)
    .filter((item) => item.status !== '已掌握').slice(0, 40)
  const dayStart = Date.parse(day + 'T00:00:00Z')
  const normalize = (text: string) => ' ' + text.toLowerCase().replace(/’/g, "'").replace(/[^a-z'-]+/g, ' ').trim() + ' '

  const ranked = candidates.map((article) => {
    const text = learning.length ? normalize(article.paragraphs.join(' ')) : ''
    const matches = learning.filter((word) => word.articleId !== article.id && text.includes(normalize(word.term)))
      .map((word) => word.term).slice(0, 4)
    const reading = progressById.get(article.id)
    const minutes = readingMinutes(article)
    const age = (dayStart - Date.parse(article.published ?? '')) / dayLength
    const freshness = Number.isFinite(age) && age >= -1 ? 4 * Math.exp(-Math.max(0, age) / 18) : 0
    const scope = reading?.completed ? -40 : reading ? -3 : 4
    const score = scope + freshness + Math.min(5, (topics.get(article.category) ?? 0) * 2.5)
      - Math.abs(levels.indexOf(article.level) - preferredLevel) * 2
      + (minutes >= 2 && minutes <= 7 ? 1.8 : -Math.max(0, minutes - 7) * 0.12)
      + matches.length * 3.6 + dailyOrder(day + '/' + article.id) * 2.3
    return { article, matches, score }
  }).sort((a, b) => b.score - a.score || a.article.id.localeCompare(b.article.id))

  // Avoid filling one batch with a single publisher or topic when alternatives exist.
  const diversified: RankedArticle[] = []
  while (ranked.length && diversified.length < 42) {
    const recentPicks = diversified.slice(-3)
    const adjusted = (item: RankedArticle) => item.score - recentPicks.reduce((total, previous) => total +
      (previous.article.category === item.article.category ? 1.6 : 0) +
      (previous.article.level === item.article.level ? 0.65 : 0) +
      (previous.article.external?.publisher === item.article.external?.publisher ? 2.2 : 0), 0)
    const best = ranked.reduce((index, item, i) => adjusted(item) > adjusted(ranked[index]) ? i : index, 0)
    diversified.push(ranked.splice(best, 1)[0])
  }
  return [...diversified, ...ranked]
}

export function chooseFeatured(ranked: RankedArticle[], progress: Progress[], previous?: DailyEdition, next = false) {
  const excluded = new Set(next ? previous?.shown : [])
  const opened = new Set(progress.map((item) => item.articleId))
  const completed = new Set(progress.filter((item) => item.completed).map((item) => item.articleId))
  const eligible = ranked.filter(({ article }) => !excluded.has(article.id))
  const unreadExternal = eligible.filter(({ article }) => article.external && !completed.has(article.id))
  const unseenExternal = unreadExternal.filter(({ article }) => !opened.has(article.id))
  const unread = eligible.filter(({ article }) => !completed.has(article.id))
  const pool = [unseenExternal, unreadExternal, unread, eligible].find((group) => group.length)
  if (!pool) return undefined
  const recentlySeen = new Set([...previous?.recent ?? [], ...previous?.shown ?? []])
  return (pool.find(({ article }) => !recentlySeen.has(article.id)) ??
    pool.find(({ article }) => article.id !== previous?.article.id) ?? pool[0]).article
}

export function setDailyEdition(day: string, ranked: RankedArticle[], progress: Progress[], nextFrom?: string, database = db) {
  return database.transaction('rw', database.editions, async () => {
    const current = await database.editions.get('daily')
    if (current?.day === day && (!nextFrom || current.article.id !== nextFrom)) return current
    const next = Boolean(nextFrom && current?.day === day)
    const article = chooseFeatured(ranked, progress, current, next)
    if (!article) return current
    const recent = [...new Set([...(current?.recent ?? []), ...(next ? [] : current?.shown ?? [])])].slice(-20)
    const edition: DailyEdition = { id: 'daily', day, article, recent, shown: [...(next ? current?.shown ?? [] : []), article.id] }
    await database.editions.put(edition)
    return edition
  })
}
