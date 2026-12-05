import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, FileText, Globe2, Plus, Search, Trash2, Upload } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { allArticles, dateKey, db, deleteArticle, estimateDifficulty, levels, libraryArticles, parsePlain, useLocal, type Article } from './data'
import { ArticleBookmark, ArticleCover, Discovery, useDiscovery } from './discovery'
import { readingMinutes, sourceName } from './external-content'
import { chooseFeatured, rankArticles, setDailyEdition } from './recommendations'
import { Empty, Modal, request, useWorkspace } from './ui'
import './library.css'

const status = (progress?: { completed: boolean }) => progress?.completed ? '已读' : progress ? '阅读中' : '未读'
type RemoteArticle = Pick<Article, 'title' | 'paragraphs' | 'author' | 'published'> & { source: string }
function ImportArticle({ close }: { close: () => void }) {
  const [method, setMethod] = useState<'paste' | 'file' | 'url'>('paste')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('自导入')
  const [body, setBody] = useState('')
  const [filename, setFilename] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [level, setLevel] = useState<Article['level'] | ''>('')
  const [remote, setRemote] = useState<RemoteArticle>()
  const { notify } = useWorkspace()
  const navigate = useNavigate()
  const parsed = useMemo(() => {
    if (method === 'url') return remote
    if (!body.trim()) return undefined
    try { return parsePlain(body, filename.toLowerCase().endsWith('.md')) } catch { return undefined }
  }, [method, remote, body, filename])
  const difficulty = parsed && estimateDifficulty(parsed.paragraphs)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (method === 'url' && !remote) {
        const result = await request<RemoteArticle>('/api/import', { url })
        setRemote(result)
        setTitle(result.title)
        return
      }
      const content = method === 'url' ? remote! : parsePlain(body, filename.toLowerCase().endsWith('.md'))
      const name = title.trim() || content.title
      if (!name || name.length > 300) throw new Error('请输入 1–300 字的文章标题。')
      const estimate = estimateDifficulty(content.paragraphs)
      if (!estimate.words) throw new Error('正文中未找到英文单词。')
      const article: Article = { ...(method === 'url' ? remote : {}), id: crypto.randomUUID(),
        title: name, paragraphs: content.paragraphs, category: category.trim() || '自导入',
        level: level || estimate.level, summary: content.paragraphs[0].slice(0, 145), original: false, cover: 0, created: Date.now() }
      await db.articles.add(article)
      notify('文章已导入')
      navigate('/read/' + article.id)
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }

  return <Modal title="导入文章" onClose={busy ? () => {} : close}>
    <form className="form-stack" onSubmit={submit}>
      <div className="segmented" aria-label="导入方式">
        {([['paste', FileText, '粘贴正文'], ['file', Upload, '上传文件'], ['url', Globe2, '公开网址']] as const).map(([key, Icon, label]) =>
          <button key={key} type="button" aria-pressed={method === key} disabled={busy} onClick={() => {
            setMethod(key); setError(''); setBody(''); setFilename(''); setRemote(undefined); setTitle(''); setLevel('')
          }}><Icon size={16} />{label}</button>)}
      </div>
      {method === 'url' && <>
        <label>文章网址<input type="url" placeholder="https://example.org/article" required value={url} disabled={busy}
          onChange={(e) => { setUrl(e.target.value); setRemote(undefined); setLevel(''); setTitle('') }} /></label>
        <p className="muted small">仅导入你有权使用的公开网页。遇到登录、订阅或动态渲染，可改用粘贴。</p>
      </>}
      {method === 'file' && <label className="upload-target"><Upload size={22} />选择 UTF-8 .txt 或 .md 文件
        <input type="file" accept=".txt,.md,text/plain,text/markdown" disabled={busy}
          onChange={async (event) => {
            const input = event.currentTarget
            const file = input.files?.[0]
            if (!file) return
            setError(''); setBody(''); setFilename(''); setTitle(''); setLevel('')
            setBusy(true)
            try {
              if (!/\.(txt|md)$/i.test(file.name) || file.size > 660000) throw new Error('请选择大小合适的 .txt 或 .md 文件。')
              const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
              const result = parsePlain(value, /\.md$/i.test(file.name))
              setBody(value); setFilename(file.name); setTitle((result.title || file.name.replace(/\.[^.]+$/, '')).slice(0, 300))
            } catch (failure) { setError(failure instanceof TypeError ? '请将文件保存为 UTF-8 编码后重试。' : (failure as Error).message) }
            finally { setBusy(false); input.value = '' }
          }} />{filename && <small>{filename}</small>}
      </label>}
      {(method === 'paste' || parsed) && <>
        <label>文章标题<input placeholder="给文章起个名字" maxLength={300} required={!parsed?.title}
          value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {method === 'paste' && <label>英文正文<textarea rows={6} required value={body} maxLength={150000}
          placeholder="粘贴英文文章，段落之间可留一空行。" onChange={(e) => { setBody(e.target.value); setLevel('') }} /></label>}
        {difficulty && <><div className="form-row">
          <label>分类<input value={category} maxLength={60} onChange={(e) => setCategory(e.target.value)} /></label>
          <label>阅读难度<select aria-label="阅读难度" value={level || difficulty.level} onChange={(e) => setLevel(e.target.value as Article['level'])}>
            {levels.map((item) => <option key={item}>{item}</option>)}
          </select></label>
        </div><p className="muted small">自动估计 {difficulty.level} · {difficulty.words} 词 · 平均句长 {difficulty.average} 词 · 长词 {difficulty.long}%</p></>}
        {method !== 'paste' && parsed && <blockquote className="import-preview">{parsed.paragraphs[0].slice(0, 320)}</blockquote>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>取消</button>
        <button type="submit" className="button primary" disabled={busy || (method === 'file' && !parsed)}>
          {busy ? '处理中…' : method === 'url' && !remote ? '提取正文' : '导入并阅读'} <ArrowRight size={17} />
        </button>
      </div>
    </form>
  </Modal>
}

function useEditionDay() {
  const [day, setDay] = useState(() => dateKey(Date.now()))
  useEffect(() => {
    function update() { setDay(dateKey(Date.now())) }
    const tomorrow = new Date()
    tomorrow.setHours(24, 0, 0, 0)
    const timeout = window.setTimeout(update, +tomorrow - Date.now() + 25)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('focus', update)
    return () => {
      window.clearTimeout(timeout)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('focus', update)
    }
  }, [day])
  return day
}

export function Library() {
  const study = useLocal(async () => ({
    stored: await db.articles.toArray(),
    progress: await db.progress.orderBy('lastRead').reverse().toArray(),
    words: await db.words.toArray(),
    edition: await db.editions.get('daily'),
  }), [], undefined)
  const day = useEditionDay()
  const discovery = useDiscovery()
  const articles = useMemo(() => allArticles(study?.stored ?? []), [study])
  const personal = libraryArticles(articles)
  const saved = new Set(personal.filter((article) => article.external).map((article) => article.id))
  const external = useMemo(() => discovery.feeds?.flatMap((feed) => feed.articles) ?? [], [discovery.feeds])
  const ranking = useMemo(() => {
    const history = new Map(articles.map((article) => [article.id, article]))
    const catalog = external.map((article) => history.get(article.id) ?? article)
    const candidates = [...new Map([...external, ...articles].map((article) => [article.id, article])).values()]
    const progress = study?.progress ?? []
    const words = study?.words ?? []
    return {
      features: rankArticles(candidates, articles, progress, words, day),
      discovery: rankArticles(catalog, articles, progress, words, day),
    }
  }, [articles, external, study, day])
  const progress = study?.progress ?? []
  const progressById = new Map(progress.map((item) => [item.articleId, item]))
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('全部')
  const [level, setLevel] = useState('')
  const [state, setState] = useState('')
  const [importing, setImporting] = useState(false)
  const [removing, setRemoving] = useState<Article>()
  const [deleting, setDeleting] = useState(false)
  const [pickingNext, setPickingNext] = useState(false)
  const [fallback, setFallback] = useState<Article>()
  const { notify } = useWorkspace()
  const edition = study?.edition?.day === day ? study.edition : undefined
  const storedFeature = articles.find((article) => article.id === edition?.article.id)
  const featured = storedFeature ?? edition?.article ?? fallback
  const discovered = [...ranking.discovery.filter(({ article }) => article.id !== featured?.id),
    ...ranking.discovery.filter(({ article }) => article.id === featured?.id)]
  const canPick = Boolean(study && discovery.feeds && (external.length || discovery.finished))
  const canAdvance = edition && progressById.get(edition.article.id)?.completed &&
    chooseFeatured(ranking.features, progress, edition, true)
  useEffect(() => {
    if (edition || !canPick || !study) return
    void setDailyEdition(day, ranking.features, study.progress).catch(() => {
      setFallback(chooseFeatured(ranking.features, study.progress, study.edition))
    })
  }, [edition, canPick, study, day, ranking.features])

  const categories = ['全部', ...new Set(personal.map((item) => item.category))]
  const ordered = [...personal.filter((article) => article.id !== featured?.id), ...personal.filter((article) => article.id === featured?.id)]
  const filtered = ordered.filter((article) => article.title.toLowerCase().includes(query.trim().toLowerCase()) &&
    (category === '全部' || article.category === category) && (!level || article.level === level) &&
    (!state || status(progressById.get(article.id)) === state))
  const last = articles.find((article) => article.id === progress[0]?.articleId)
  const latest = last && progressById.get(last.id)

  return <main className="page library">
    <header className="library-masthead">
      <div>
        <p className="library-edition">英文阅读文库</p>
        <h1><span lang="en">The Reading Room</span><span className="visually-hidden"> 文章库</span></h1>
      </div>
      <button className="button secondary import-button" onClick={() => setImporting(true)}><Plus size={17} />导入文章</button>
    </header>
    {featured ? <section className="featured" aria-label="今日精选">
      <Link className="featured-cover" to={'/read/' + featured.id} tabIndex={-1} aria-label={'阅读精选文章 ' + featured.title}><ArticleCover article={featured} /></Link>
      <div className="featured-copy">
        <p className="feature-label"><strong>今日精选</strong><span>{sourceName(featured)}</span><span>· {featured.category}</span></p>
        <h2 lang="en">{featured.title}</h2>
        <p className="feature-dek">{featured.summary}</p>
        <div className="feature-footer">
          <p className="feature-meta">{featured.level} <span aria-hidden="true">·</span> {readingMinutes(featured)} 分钟</p>
          {canAdvance ? <button className="feature-link feature-next" disabled={pickingNext} onClick={async () => {
            setPickingNext(true)
            try { await setDailyEdition(day, ranking.features, progress, featured.id) }
            catch { notify('暂时无法更新推荐，请重试。', true) }
            finally { setPickingNext(false) }
          }}>下一篇推荐 <ArrowRight size={17} /></button>
            : <Link className="feature-link" to={'/read/' + featured.id}>开始阅读 <ArrowUpRight size={17} /></Link>}
        </div>
      </div>
    </section> : <section className="featured" aria-label="今日精选" aria-busy="true">
      <div className="featured-cover" /><div className="featured-copy">
        <p className="feature-label"><strong>今日精选</strong></p><p className="feature-dek" role="status">正在挑选文章…</p>
      </div>
    </section>}
    {last && latest && <Link className="recent" to={'/read/' + last.id}>
      <span className="recent-label"><BookOpen size={17} />{latest.completed ? '最近读完' : '继续上次阅读'}</span>
      <strong lang="en">{last.title}</strong>
      {!latest.completed && <span className="recent-progress">{latest.percent}%</span>}<ArrowRight size={17} />
    </Link>}
    <Discovery ranked={discovered} saved={saved} state={discovery} />
    <section className="article-collection" aria-labelledby="collection-title">
      <div className="collection-title"><h2 id="collection-title">我的文库</h2><span aria-live="polite">{filtered.length} 篇</span></div>
      <div className="collection-filter library-filters">
        <div className="filter-tabs" role="group" aria-label="分类筛选">{categories.map((item) =>
          <button key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}</div>
        <div className="filter-fields">
          <label className="search"><Search size={17} /><input aria-label="搜索文章" placeholder="搜索标题" type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <select aria-label="难度筛选" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">全部难度</option>{levels.map((item) => <option key={item}>{item}</option>)}</select>
          <select aria-label="阅读状态筛选" value={state} onChange={(e) => setState(e.target.value)}><option value="">阅读状态</option>{['未读', '阅读中', '已读'].map((item) => <option key={item}>{item}</option>)}</select>
        </div>
      </div>
      {filtered.length ? <div className="article-grid">{filtered.map((article) => {
        const reading = status(progressById.get(article.id))
        return <article className="article-card" key={article.id}>
          <Link className="card-cover" to={'/read/' + article.id} tabIndex={-1} aria-label={'封面 · ' + article.title}><ArticleCover article={article} lazy /></Link>
          <div className="card-copy">
            <div className="card-meta"><span>{article.category} · {sourceName(article)}</span><span>{article.level} · {readingMinutes(article)} 分钟</span></div>
            <h3 lang="en"><Link to={'/read/' + article.id}>{article.title}</Link></h3>
            <p>{article.summary}</p>
            <div className="card-bottom"><span className="reading-state" data-state={reading}>{reading}</span>
              {article.external ? <ArticleBookmark article={article} saved compact />
                : !article.original && <button className="icon-button compact" onClick={() => setRemoving(article)} aria-label={'删除 ' + article.title}><Trash2 size={16} /></button>}
              <Link to={'/read/' + article.id} aria-label={'阅读 ' + article.title} className="card-arrow"><ArrowUpRight size={19} /></Link>
            </div>
          </div>
        </article>
      })}</div> : <Empty title="没有找到文章" detail="试试更换关键词、分类或难度。" />}
    </section>
    {importing && <ImportArticle close={() => setImporting(false)} />}
    {removing && <Modal title="删除这篇文章？" onClose={() => !deleting && setRemoving(undefined)}>
      <p>《{removing.title}》及其阅读进度、词条和笔记将从本地资料中删除。已记录的学习活动会保留。</p>
      <div className="modal-actions"><button className="button secondary" disabled={deleting} onClick={() => setRemoving(undefined)}>取消</button>
        <button className="button danger" disabled={deleting} onClick={async () => {
          setDeleting(true)
          try { await deleteArticle(removing); setRemoving(undefined); setCategory('全部'); notify('文章已删除') }
          catch { notify('删除失败，请重试。', true) } finally { setDeleting(false) }
        }}>确认删除</button></div>
    </Modal>}
  </main>
}
