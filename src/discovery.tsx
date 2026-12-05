import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Bookmark, FileText, RefreshCw, Shuffle } from 'lucide-react'
import { Link } from 'react-router'
import { db, levels, openExternalArticle, publisherIds, useLocal, type Article, type FeedCache } from './data'
import { displayDate, externalMedia, publisherInfo, readingMinutes, sourceName, syncDiscovery } from './external-content'
import { offlineClassics } from './classics'
import type { RankedArticle } from './recommendations'
import { Empty, useWorkspace } from './ui'

export function useDiscovery() {
  const cached = useLocal(() => db.feeds.toArray(), [], undefined as FeedCache[] | undefined)
  const [lastSync, setLastSync] = useState<FeedCache[]>()
  const active = useRef<AbortController | null>(null)
  const [refreshing, setRefreshing] = useState(true)
  const [finished, setFinished] = useState(false)
  const [failed, setFailed] = useState(false)
  const [manualFailed, setManualFailed] = useState(false)
  const refresh = useCallback((force = false) => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setRefreshing(true)
    setManualFailed(false)
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
    const report = (failed: boolean) => {
      setFailed(failed)
      setManualFailed(force && failed)
    }
    void syncDiscovery(force, signal).then(async (sources) => {
      const feeds = await db.feeds.toArray()
      if (controller.signal.aborted) return
      setLastSync(feeds)
      report(!sources.some((item) => item.status === 'ready'))
    }).catch(() => {
      if (!controller.signal.aborted) report(true)
    }).finally(() => {
      if (controller.signal.aborted) return
      active.current = null
      setFinished(true)
      setRefreshing(false)
    })
  }, [])

  useEffect(() => {
    const refreshOnline = () => refresh()
    refresh()
    const interval = window.setInterval(refreshOnline, 5 * 60_000)
    window.addEventListener('online', refreshOnline)
    return () => {
      active.current?.abort()
      active.current = null
      window.clearInterval(interval)
      window.removeEventListener('online', refreshOnline)
    }
  }, [refresh])

  return { feeds: lastSync ?? cached, finished, refreshing, failed, manualFailed, refresh }
}

export async function findExternalArticle(id: string, signal: AbortSignal) {
  const readCache = async () => {
    const [sources, edition] = await Promise.all([db.feeds.toArray(), db.editions.get('daily')])
    return sources.flatMap((item) => item.articles).find((item) => item.id === id) ??
      (edition?.article.id === id ? edition.article : undefined) ?? offlineClassics.find((item) => item.id === id)
  }
  const cached = await readCache()
  if (cached) return cached
  try { await syncDiscovery(false, AbortSignal.any([signal, AbortSignal.timeout(15_000)])) }
  catch { return undefined }
  return readCache()
}

export function ArticleCover({ article, lazy = false }: { article: Article; lazy?: boolean }) {
  const image = externalMedia(article, 'image')
  const [broken, setBroken] = useState<string>()
  const [loaded, setLoaded] = useState<string>()
  const fallback = '/covers/' + article.cover + '.jpg'
  if (!article.external && !article.original) return <div className="cover imported-cover"><FileText strokeWidth={1} size={46} /></div>
  if (image && broken !== image) return <span className="cover publisher-cover" style={{ backgroundImage: 'url(' + fallback + ')' }}>
    <img src={image} alt="" loading={lazy ? 'lazy' : 'eager'} referrerPolicy="no-referrer" data-loaded={loaded === image}
      onLoad={() => setLoaded(image)} onError={() => setBroken(image)} />
  </span>
  return <img className="cover" src={fallback} alt="" loading={lazy ? 'lazy' : 'eager'} />
}

export function ArticleBookmark({ article, saved, compact = false }: { article: Article; saved: boolean; compact?: boolean }) {
  const { notify } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const label = saved ? '取消收藏' : '收藏到我的文库'
  return <button className={compact ? 'icon-button compact' : 'text-button article-bookmark'}
    type="button" disabled={busy} aria-pressed={saved} title={label}
    aria-label={compact ? label + ' ' + article.title : undefined}
    onClick={async () => {
      setBusy(true)
      try {
        await openExternalArticle(article, !saved)
        notify(saved ? '已从我的文库移除，学习记录已保留。' : '已收藏到我的文库')
      } catch { notify('收藏状态未能保存，请重试。', true) }
      finally { setBusy(false) }
    }}>
    <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />{!compact && (saved ? '已收藏到文库' : label)}
  </button>
}

const batchSize = 3
type DiscoveryState = ReturnType<typeof useDiscovery>

export function Discovery({ ranked, saved, state }: {
  ranked: RankedArticle[]; saved: Set<string>; state: DiscoveryState
}) {
  const [source, setSource] = useState('')
  const [topic, setTopic] = useState('')
  const [level, setLevel] = useState('')
  const [batch, setBatch] = useState(0)
  const categories = [...new Set(ranked.map(({ article }) => article.category))]
  const filtered = ranked.filter(({ article }) => (!source || article.external?.publisher === source) &&
    (!topic || article.category === topic) && (!level || article.level === level))
  const batches = Math.ceil(filtered.length / batchSize)
  const index = batch % Math.max(1, batches)
  const stories = filtered.slice(index * batchSize, index * batchSize + batchSize)

  return <section className="article-collection external-discovery" aria-labelledby="discover-title">
    <div className="collection-title">
      <h2 id="discover-title">外刊发现</h2>
      <div className="discover-actions">
        <button className="text-button" disabled={batches < 2} onClick={() => setBatch(index + 1)}><Shuffle size={15} />换一批</button>
        <button className="text-button" disabled={state.refreshing} onClick={() => state.refresh(true)}><RefreshCw size={15} />{state.refreshing ? '正在查找…' : '刷新外刊'}</button>
      </div>
    </div>
    <div className="collection-filter discover-filters">
      <div className="filter-fields">
        <select aria-label="外刊来源" value={source} onChange={(event) => { setSource(event.target.value); setBatch(0) }}>
          <option value="">全部来源</option>{publisherIds.map((name) => <option key={name} value={name}>{publisherInfo[name].name}</option>)}
        </select>
        <select aria-label="外刊主题" value={topic} onChange={(event) => { setTopic(event.target.value); setBatch(0) }}>
          <option value="">全部主题</option>{categories.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select aria-label="外刊难度" value={level} onChange={(event) => { setLevel(event.target.value); setBatch(0) }}>
          <option value="">全部难度</option>{levels.map((name) => <option key={name}>{name}</option>)}
        </select>
      </div>
      {state.manualFailed && ranked.length > 0 && <p className="muted small" role="status">暂时无法刷新，请稍后再试。</p>}
    </div>
    {stories.length ? <div className="article-grid">{stories.map(({ article, matches }) => {
      const published = displayDate(article.published)
      const link = '/read/' + article.id
      return <article className="article-card" key={article.id}>
        <Link className="card-cover" to={link} tabIndex={-1} aria-label={'封面 · ' + article.title}><ArticleCover article={article} lazy /></Link>
        <div className="card-copy">
          <div className="card-meta"><span>{sourceName(article)} · {article.category}</span>
            <span>{article.level} · {readingMinutes(article)} 分钟</span></div>
          <h3 lang="en"><Link to={link}>{article.title}</Link></h3>
          <p lang="en">{article.summary}</p>
          <div className="card-bottom discover-card-bottom">
            <span className="discover-date">{published ? <time dateTime={published}>{published}</time> : null}
              {article.external?.excerpt && <span>原著节选</span>}
              {matches.length > 0 && <span className="word-match" title={matches.join('、')}>复习 {matches.length} 个生词</span>}</span>
            <ArticleBookmark article={article} saved={saved.has(article.id)} compact />
            <Link to={link} className="card-arrow" aria-label={'阅读 ' + article.title}><ArrowUpRight size={19} /></Link>
          </div>
        </div>
      </article>
    })}</div> : ranked.length ? <Empty title="没有符合条件的文章" detail="试试更换筛选条件。" />
      : state.refreshing ? <p className="muted small" role="status">正在找新文章…</p>
        : state.failed ? <Empty title="暂时无法加载外刊" detail="可以稍后刷新，或先到我的文库阅读。" />
          : <Empty title="暂时没有新文章" detail="晚些时候再来看看。" />}
  </section>
}
