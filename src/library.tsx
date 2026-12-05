import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Plus, RefreshCw, Search, Shuffle, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { ArticleArt } from './article-art'
import { useCatalog } from './catalog-client'
import { allArticles, dateKey, db, deleteArticle, levels, publisherIds, useLocal, type Article, type Progress } from './data'
import { ArticleCard } from './discovery'
import { displayDate, publisherInfo, readingMinutes, refreshedArticleImage, sourceName } from './external-content'
import { ImportArticle } from './import-article'
import { chooseFeatured, rankArticles, setDailyEdition } from './recommendations'
import { Empty, Modal, useWorkspace } from './ui'
import './library.css'

const none: Article[] = []
const readState = (progress?: Progress) => progress?.completed ? '已读' : progress ? '阅读中' : '未读'
const dateOf = (value?: string) => Date.parse(value ?? '') || 0
const pageSize = 12
const recommendationKey = 'linguaflow-recommendation-batch'

function useStudy() {
  return useLocal(async () => {
    const [stored, progress, words, notes, edition] = await Promise.all([
      db.articles.toArray(), db.progress.orderBy('lastRead').reverse().toArray(), db.words.toArray(),
      db.notes.orderBy('articleId').keys(), db.editions.get('daily'),
    ])
    const articles = allArticles(stored)
    const progressById = new Map(progress.map((item) => [item.articleId, item]))
    const learned = new Set([...progressById.keys(), ...notes, ...words.map((word) => word.articleId)])
    const saved = new Set(stored.filter((item) => item.external?.saved).map((item) => item.id))
    return { articles, progress, progressById, learned, saved, words, edition }
  }, [], undefined)
}

function useEditionDay() {
  const [day, setDay] = useState(() => dateKey(Date.now()))
  useEffect(() => {
    const update = () => setDay(dateKey(Date.now()))
    const tomorrow = new Date()
    tomorrow.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(update, +tomorrow - Date.now() + 35)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('focus', update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('focus', update)
    }
  }, [day])
  return day
}

function ImportButton({ open }: { open: () => void }) {
  return <button className="button secondary import-button" onClick={open}><Plus size={17} />导入文章</button>
}

export function Home() {
  const catalog = useCatalog()
  const external = catalog.articles ?? none
  const study = useStudy()
  const day = useEditionDay()
  const { notify } = useWorkspace()
  const [importing, setImporting] = useState(false)
  const [nextBusy, setNextBusy] = useState(false)
  const [batch, setBatch] = useState(() => {
    try { return Math.max(0, Number(sessionStorage.getItem(recommendationKey + ':' + day)) || 0) }
    catch { return 0 }
  })
  const ranking = useMemo(() => {
    const articles = study?.articles ?? allArticles([])
    const own = new Map(articles.map((article) => [article.id, article]))
    const merged = external.map((item) => own.get(item.id) ?? item)
    const candidates = [...merged, ...articles.filter((article) => !article.external)]
    return {
      articles,
      all: rankArticles(candidates, articles, study?.progress ?? [], study?.words ?? [], day),
      externalIds: new Set(merged.map((article) => article.id)),
    }
  }, [external, study, day])
  const progress = study?.progress ?? []
  const edition = study?.edition?.day === day ? study.edition : undefined
  const current = edition?.article ?? ranking.all.find(({ article }) => article.original)?.article
  const featured = current && refreshedArticleImage(ranking.articles.find((item) => item.id === current.id) ?? current,
    external.find((item) => item.id === current.id))
  const announced = catalog.status?.total ?? catalog.status?.sources.reduce((count, source) => count + source.articles.length, 0) ?? 0
  const canPick = Boolean(study && (external.length ||
    (catalog.finished && !announced && !catalog.status?.updating && !catalog.status?.filling)))
  useEffect(() => {
    if (edition || !canPick || !study) return
    void setDailyEdition(day, ranking.all, study.progress).catch(() => {})
  }, [edition, canPick, day, ranking.all, study])

  const eligible = ranking.all.filter(({ article }) => ranking.externalIds.has(article.id) && article.id !== featured?.id)
  const unseen = eligible.filter(({ article }) => !study?.progressById.get(article.id)?.completed &&
    !edition?.shown.includes(article.id) && !edition?.recent?.includes(article.id))
  const recommendations = unseen.length >= 3 ? unseen : eligible
  const groups = Math.max(1, Math.ceil(recommendations.length / 3))
  const index = batch % groups
  const selected = recommendations.slice(index * 3, index * 3 + 3)
  const used = new Set([featured?.id, ...selected.map(({ article }) => article.id)])
  const latest = [...external].filter((article) => !used.has(article.id))
    .sort((a, b) => dateOf(b.published) - dateOf(a.published) || b.created - a.created).slice(0, 4)
  const last = ranking.articles.find((article) => article.id === progress[0]?.articleId)
  const lastProgress = last && study?.progressById.get(last.id)
  const due = study?.words.filter((word) => word.due <= Date.now()).length ?? 0
  const finished = progress.filter((item) => item.completed).length
  const canAdvance = edition && chooseFeatured(ranking.all, progress, edition, true)

  return <main className="page library reading-home">
    <header className="library-masthead"><div>
      <p className="library-edition">英文阅读与学习</p>
      <h1 lang="en">The Reading Room</h1>
    </div><ImportButton open={() => setImporting(true)} /></header>
    {featured && <section className="featured" aria-label="今日精选">
      <ArticleArt article={featured} className="featured-cover" to={'/read/' + featured.id} />
      <div className="featured-copy">
        <p className="feature-label"><strong>今日精选</strong><span>{sourceName(featured)}</span><span>· {featured.category}</span></p>
        <h2 lang="en">{featured.title}</h2>
        <p className="feature-dek">{featured.summary}</p>
        <div className="feature-footer">
          <p className="feature-meta">{featured.level} · {readingMinutes(featured)} 分钟</p>
          <div className="home-actions">
            {canAdvance && <button className="feature-link feature-next" disabled={nextBusy} onClick={async () => {
              setNextBusy(true)
              try { await setDailyEdition(day, ranking.all, progress, featured.id) }
              catch { notify('暂时无法更新推荐，请重试。', true) }
              finally { setNextBusy(false) }
            }}>换一篇 <Shuffle size={15} /></button>}
            <Link className="feature-link" to={'/read/' + featured.id}>开始阅读 <ArrowUpRight size={17} /></Link>
          </div>
        </div>
      </div>
    </section>}
    {last && lastProgress && <Link className="recent" to={'/read/' + last.id}>
      <span className="recent-label"><BookOpen size={17} />{lastProgress.completed ? '最近读完' : '继续上次阅读'}</span>
      <strong lang="en">{last.title}</strong>
      {!lastProgress.completed && <span className="recent-progress">{lastProgress.percent}%</span>}<ArrowRight size={17} />
    </Link>}
    <nav className="home-study" aria-label="我的学习进度">
      <Link to="/stats"><strong>{finished}</strong> 篇已读</Link>
      <Link to="/words?review=1"><strong>{due}</strong> 个词待复习</Link>
      <Link to="/library">我的文库 <ArrowUpRight size={15} /></Link>
    </nav>
    <section className="article-collection" aria-labelledby="recommend-title">
      <div className="collection-title"><h2 id="recommend-title">为你推荐</h2><div className="home-actions">
        {recommendations.length > 3 && <button className="text-button" onClick={() => {
          const next = (index + 1) % groups
          setBatch(next)
          try { sessionStorage.setItem(recommendationKey + ':' + day, String(next)) } catch { /* The batch remains usable in memory. */ }
        }}><Shuffle size={16} />换一批</button>}
        <Link className="text-button" to="/discover">前往文章广场 <ArrowUpRight size={16} /></Link>
      </div></div>
      {selected.length ? <div className="article-grid home-recommendations">{selected.map(({ article, matches }) =>
        <ArticleCard key={article.id} article={article} matches={matches} saved={study?.saved.has(article.id)} />)}</div>
        : <p className="muted small" role="status">{catalog.failed ? '暂时无法加载外刊，文库里的文章仍可阅读。' : '正在为你寻找可读外刊…'}</p>}
    </section>
    {latest.length > 0 && <section className="article-collection" aria-labelledby="latest-title">
      <div className="collection-title"><h2 id="latest-title">最新外刊</h2><Link className="text-button" to="/discover">浏览全部 <ArrowUpRight size={16} /></Link></div>
      <ul className="latest-list">{latest.map((article) => <li key={article.id}>
        <Link to={'/read/' + article.id}><span>{sourceName(article)} · {article.category}</span><strong lang="en">{article.title}</strong>
          <time>{displayDate(article.published)}</time><ArrowUpRight size={16} /></Link>
      </li>)}</ul>
    </section>}
    {importing && <ImportArticle close={() => setImporting(false)} />}
  </main>
}

export function Square() {
  const catalog = useCatalog()
  const external = catalog.articles ?? none
  const study = useStudy()
  const day = useEditionDay()
  const [search, setSearch] = useState('')
  const deferred = useDeferredValue(search)
  const [source, setSource] = useState('')
  const [topic, setTopic] = useState('')
  const [level, setLevel] = useState('')
  const [state, setState] = useState('')
  const [sort, setSort] = useState('published')
  const [page, setPage] = useState(0)
  const [importing, setImporting] = useState(false)
  const categories = [...new Set(external.map((item) => item.category))].sort()
  const normalized = useMemo(() => new Map(external.map((article) =>
    [article.id, [article.title, ...article.paragraphs].join(' ').toLocaleLowerCase()])), [external])
  const matched = useMemo(() => {
    const terms = deferred.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    const history = new Map(study?.articles.map((item) => [item.id, item]))
    const candidates = external.map((item) => history.get(item.id) ?? item).filter((article) =>
      (!source || article.external?.publisher === source) && (!topic || article.category === topic) &&
      (!level || article.level === level) && (!state || readState(study?.progressById.get(article.id)) === state) &&
      terms.every((term) => normalized.get(article.id)?.includes(term) || article.title.toLowerCase().includes(term)))
    if (sort === 'personal') return rankArticles(candidates, study?.articles ?? [], study?.progress ?? [], study?.words ?? [], day)
    candidates.sort((a, b) => (sort === 'added' ? 0 : dateOf(b.published) - dateOf(a.published)) ||
      b.created - a.created || a.title.localeCompare(b.title))
    return candidates.map((article) => ({ article, matches: [] as string[] }))
  }, [deferred, external, study, source, topic, level, state, sort, normalized, day])
  const pages = Math.max(1, Math.ceil(matched.length / pageSize))
  const shown = Math.min(page, pages - 1)
  const slice = matched.slice(shown * pageSize, shown * pageSize + pageSize)
  const updatePage = (index: number) => {
    setPage(index)
    document.getElementById('square-results')?.scrollIntoView({ block: 'start' })
  }
  const updated = catalog.status?.updated

  return <main className="page library square">
    <header className="reading-page-header">
      <div><p className="library-edition" lang="en">The Article Exchange</p><h1>文章广场</h1>
        <p className="reading-page-meta"><strong aria-live="polite">{catalog.status?.total || external.length} 篇外刊</strong>
          {updated ? <span>最近更新 {new Date(updated).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span> : null}
          {catalog.status?.filling && <span>正在持续收录</span>}</p>
      </div>
      <div className="home-actions"><button className="button secondary" disabled={catalog.refreshing} onClick={() => catalog.refresh(true)}>
        <RefreshCw size={16} />{catalog.refreshing ? '正在刷新…' : '刷新外刊'}</button><ImportButton open={() => setImporting(true)} /></div>
    </header>
    <section id="square-results" aria-label="全部外刊">
      <div className="square-filters">
        <label className="search"><Search size={18} /><input type="search" aria-label="搜索外刊" placeholder="搜索标题或正文" value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(0) }} /></label>
        <div className="filter-fields">
          <select aria-label="外刊来源" value={source} onChange={(event) => { setSource(event.target.value); setPage(0) }}>
            <option value="">全部来源</option>{publisherIds.map((id) => <option key={id} value={id}>{publisherInfo[id].name}</option>)}
          </select>
          <select aria-label="外刊主题" value={topic} onChange={(event) => { setTopic(event.target.value); setPage(0) }}>
            <option value="">全部主题</option>{categories.map((item) => <option key={item}>{item}</option>)}
          </select>
          <select aria-label="外刊难度" value={level} onChange={(event) => { setLevel(event.target.value); setPage(0) }}>
            <option value="">全部难度</option>{levels.map((item) => <option key={item}>{item}</option>)}
          </select>
          <select aria-label="外刊阅读状态" value={state} onChange={(event) => { setState(event.target.value); setPage(0) }}>
            <option value="">阅读状态</option>{['未读', '阅读中', '已读'].map((item) => <option key={item}>{item}</option>)}
          </select>
          <select aria-label="外刊排序" value={sort} onChange={(event) => { setSort(event.target.value); setPage(0) }}>
            <option value="published">最新发布</option><option value="added">最近收录</option><option value="personal">个性化推荐</option>
          </select>
        </div>
      </div>
      {catalog.manualFailed && <p className="muted small" role="status">暂时无法刷新，请稍后再试。</p>}
      {slice.length ? <div className="article-grid square-grid">{slice.map(({ article, matches }) =>
        <ArticleCard key={article.id} article={article} matches={matches} saved={study?.saved.has(article.id)} />)}</div>
        : external.length ? <Empty title="没有符合条件的文章" detail="试试更换关键词或筛选条件。" />
          : catalog.failed ? <Empty title="暂时无法加载外刊" detail="可以稍后刷新，或先阅读文库里的文章。" link={['/library', '打开我的文库']} />
            : <Empty title="正在收录外刊" detail="可先阅读已有文章，外刊准备好后会自动出现。" link={['/library', '打开我的文库']} />}
      {pages > 1 && <nav className="square-pagination" aria-label="外刊分页">
        <button className="button secondary" disabled={shown === 0} onClick={() => updatePage(shown - 1)}><ArrowLeft size={16} />上一页</button>
        <span aria-live="polite">第 {shown + 1} / {pages} 页 · {matched.length} 篇</span>
        <button className="button secondary" disabled={shown === pages - 1} onClick={() => updatePage(shown + 1)}>下一页<ArrowRight size={16} /></button>
        <form className="square-page-jump" onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const target = Number(new FormData(form).get('page'))
          form.reset()
          updatePage(target - 1)
        }}>
          <label htmlFor="square-page-number">页码</label>
          <input id="square-page-number" name="page" type="number" inputMode="numeric" required
            min={1} max={pages} step={1} placeholder={String(shown + 1)} />
          <button className="button secondary" type="submit">跳转</button>
        </form>
      </nav>}
    </section>
    {importing && <ImportArticle close={() => setImporting(false)} />}
  </main>
}

const libraryTabs = ['全部', '收藏', '阅读中', '已读', '自行导入'] as const
export function Library() {
  const study = useStudy()
  const { notify } = useWorkspace()
  const [tab, setTab] = useState<typeof libraryTabs[number]>('全部')
  const [search, setSearch] = useState('')
  const [level, setLevel] = useState('')
  const [importing, setImporting] = useState(false)
  const [removing, setRemoving] = useState<Article>()
  const [deleting, setDeleting] = useState(false)
  const stateOf = (article: Article) => {
    const position = study?.progressById.get(article.id)
    return position ? readState(position) : study?.learned.has(article.id) ? '阅读中' : '未读'
  }
  const personal = (study?.articles ?? allArticles([])).filter((article) =>
    !article.external || article.external.saved || study?.learned.has(article.id))
  const filtered = personal.filter((article) => {
    const state = stateOf(article)
    const included = tab === '全部' || (tab === '收藏' && article.external?.saved) ||
      (tab === '自行导入' && !article.original && !article.external) || state === tab
    return included && (!level || level === article.level) && article.title.toLowerCase().includes(search.trim().toLowerCase())
  })
  return <main className="page library personal-library">
    <header className="reading-page-header"><div><p className="library-edition" lang="en">My Library</p><h1>我的文库</h1>
      <p className="reading-page-meta"><strong>{personal.length} 篇文章</strong><span>收藏、导入与阅读记录</span></p></div>
      <ImportButton open={() => setImporting(true)} />
    </header>
    <section aria-label="我的文库">
      <div className="collection-filter library-filters">
        <div className="filter-tabs" role="group" aria-label="文库筛选">{libraryTabs.map((item) =>
          <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</div>
        <div className="filter-fields">
          <label className="search"><Search size={17} /><input type="search" aria-label="搜索文章" placeholder="搜索标题" value={search}
            onChange={(event) => setSearch(event.target.value)} /></label>
          <select value={level} aria-label="文库难度" onChange={(event) => setLevel(event.target.value)}>
            <option value="">全部难度</option>{levels.map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
      </div>
      {filtered.length ? <div className="article-grid personal-grid">{filtered.map((article) => <ArticleCard key={article.id} article={article}
        saved={study?.saved.has(article.id)} state={stateOf(article)}
        tools={!article.original && !article.external && <button className="icon-button compact" onClick={() => setRemoving(article)}
          aria-label={'删除 ' + article.title}><Trash2 size={16} /></button>} />)}</div>
        : <Empty title="没有符合条件的文章" detail="导入新文章，或到文章广场收藏感兴趣的外刊。" link={['/discover', '浏览文章广场']} />}
    </section>
    {importing && <ImportArticle close={() => setImporting(false)} />}
    {removing && <Modal title="删除这篇文章？" onClose={() => !deleting && setRemoving(undefined)}>
      <p>《{removing.title}》及其阅读进度、词条和笔记将从本地资料中删除。已记录的学习活动会保留。</p>
      <div className="modal-actions"><button className="button secondary" disabled={deleting} onClick={() => setRemoving(undefined)}>取消</button>
        <button className="button danger" disabled={deleting} onClick={async () => {
          setDeleting(true)
          try { await deleteArticle(removing); setRemoving(undefined); notify('文章已删除') }
          catch { notify('删除失败，请重试。', true) }
          finally { setDeleting(false) }
        }}>确认删除</button></div>
    </Modal>}
  </main>
}
