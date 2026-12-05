import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Bookmark } from 'lucide-react'
import { Link } from 'react-router'
import { db, openExternalArticle, type Article } from './data'
import { asExternalArticle, displayDate, readingMinutes, sourceName, type FeedEntry } from './external-content'
import { ArticleArt } from './article-art'
import { offlineClassics } from './classics'
import { request, useWorkspace } from './ui'

export async function findExternalArticle(id: string, signal: AbortSignal) {
  const [article, edition] = await Promise.all([db.catalog.get(id), db.editions.get('daily')])
  const cached = article ?? (edition?.article.id === id ? edition.article : undefined) ?? offlineClassics.find((item) => item.id === id)
  if (cached) return cached
  try {
    const remote = await request<FeedEntry>('/api/discover/article/' + encodeURIComponent(id), undefined,
      AbortSignal.any([signal, AbortSignal.timeout(10_000)]))
    return asExternalArticle(remote)
  } catch { return undefined }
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
        notify(saved ? '已取消收藏，学习记录已保留。' : '已收藏到我的文库')
      } catch { notify('收藏状态未能保存，请重试。', true) }
      finally { setBusy(false) }
    }}>
    <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />{!compact && (saved ? '已收藏到文库' : label)}
  </button>
}

export function ArticleCard({ article, saved = false, matches = [], state, tools }: {
  article: Article; saved?: boolean; matches?: string[]; state?: string; tools?: ReactNode
}) {
  const published = displayDate(article.published)
  const link = '/read/' + article.id
  return <article className="article-card">
    <ArticleArt article={article} className="card-cover" to={link} lazy />
    <div className="card-copy">
      <div className="card-meta"><span>{sourceName(article)} · {article.category}</span>
        <span>{article.level} · {readingMinutes(article)} 分钟</span></div>
      <h3 lang="en"><Link to={link}>{article.title}</Link></h3>
      <p>{article.summary}</p>
      <div className="card-bottom discover-card-bottom">
        {state ? <span className="reading-state" data-state={state}>{state}</span> :
          <span className="discover-date">{published && <time dateTime={published}>{published}</time>}
            {article.external?.excerpt && <span>原著节选</span>}
            {matches.length > 0 && <span className="word-match" title={matches.join('、')}>复习 {matches.length} 个生词</span>}</span>}
        {tools}
        {article.external && <ArticleBookmark article={article} saved={saved} compact />}
        <Link to={link} className="card-arrow" aria-label={'阅读 ' + article.title}><ArrowUpRight size={19} /></Link>
      </div>
    </div>
  </article>
}
