import { useMemo, useState, type FormEvent } from 'react'
import { ArrowRight, FileText, Globe2, Rss, Trash2, Upload } from 'lucide-react'
import { useNavigate } from 'react-router'
import { allArticles, db, estimateDifficulty, levels, parsePlain, useLocal, type Article } from './data'
import { Modal, request, useWorkspace } from './ui'

type Draft = Pick<Article, 'title' | 'paragraphs' | 'source' | 'author' | 'published' | 'image' | 'imageAlt' | 'imageCredit'> &
  { key: string; category: string; level: Article['level']; selected: boolean }
type Remote = Omit<Draft, 'key' | 'category' | 'level' | 'selected'>
type Feed = { url: string; title: string; articles: { title: string; url: string; published?: string }[] }
const modes = [['paste', FileText, '粘贴正文'], ['file', Upload, '上传文件'], ['url', Globe2, '公开网址'], ['feed', Rss, 'RSS 订阅']] as const
type Mode = typeof modes[number][0]
const batchLimit = 12

function sourceKey(value?: string) {
  if (!value) return ''
  try {
    const url = new URL(value)
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|ref$)/i.test(key)) url.searchParams.delete(key)
    }
    url.searchParams.sort()
    return url.hostname.toLowerCase().replace(/^www\./, '') + (url.pathname.replace(/\/+$/, '') || '/') + url.search
  } catch { return '' }
}
const textKey = (paragraphs: string[]) => paragraphs.join(' ').toLowerCase().replace(/\s+/g, ' ').trim()

function draft(item: Remote): Draft {
  const { level, words } = estimateDifficulty(item.paragraphs)
  if (!words || !item.title.trim()) throw new Error('没有找到有效标题或英文正文。')
  return { ...item, key: crypto.randomUUID(), category: '自导入', level, selected: true }
}

async function saveArticles(inputs: Draft[]) {
  return db.transaction('rw', db.articles, async () => {
    const existing = allArticles(await db.articles.toArray())
    const urls = new Set(existing.map((item) => sourceKey(item.source)).filter(Boolean))
    const texts = new Set(existing.map((item) => textKey(item.paragraphs)))
    const saved: Article[] = []
    let duplicates = 0
    for (const { key, selected, ...content } of inputs) {
      if (!selected) continue
      const name = content.title.trim()
      if (!name || name.length > 300) throw new Error('文章标题需要 1–300 个字符。')
      const source = sourceKey(content.source)
      const text = textKey(content.paragraphs)
      if ((source && urls.has(source)) || texts.has(text)) { duplicates++; continue }
      if (source) urls.add(source)
      texts.add(text)
      saved.push({ ...content, id: key, title: name, category: content.category.trim() || '自导入',
        summary: content.paragraphs[0].slice(0, 190), original: false, created: Date.now() })
    }
    if (saved.length) await db.articles.bulkAdd(saved)
    return { saved, duplicates }
  })
}

export function ImportArticle({ close }: { close: () => void }) {
  const { notify } = useWorkspace()
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('paste')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [address, setAddress] = useState('')
  const [feedAddress, setFeedAddress] = useState('')
  const [category, setCategory] = useState('自导入')
  const [level, setLevel] = useState<Article['level'] | ''>('')
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [feed, setFeed] = useState<Feed>()
  const [selected, setSelected] = useState<string[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const subscriptions = useLocal(async () => (await db.subscriptions.toArray()).sort((a, b) => b.created - a.created), [], [])
  const owned = useLocal(() => db.articles.toArray(), [], [] as Article[])
  const known = useMemo(() => ({
    sources: new Set(owned.map((article) => sourceKey(article.source)).filter(Boolean)),
    texts: new Set(allArticles(owned).map((article) => textKey(article.paragraphs))),
  }), [owned])
  const estimate = useMemo(() => {
    if (!body.trim() || mode !== 'paste') return undefined
    try { return estimateDifficulty(parsePlain(body).paragraphs) } catch { return undefined }
  }, [body, mode])

  function changeMode(next: Mode) {
    setMode(next)
    setDrafts([])
    setErrors([])
  }

  async function work(action: () => Promise<void>) {
    setBusy(true)
    setErrors([])
    try { await action() }
    catch (error) { setErrors([error instanceof Error ? error.message : '暂时无法导入。']) }
    finally { setBusy(false) }
  }

  async function preview<T>(inputs: T[], label: (value: T) => string, load: (value: T) => Promise<Remote>) {
    if (!inputs.length || inputs.length > batchLimit) throw new Error('每次可以预览 1–12 篇文章。')
    const results: Draft[] = []
    const failures: string[] = []
    for (let index = 0; index < inputs.length; index += 3) {
      const group = inputs.slice(index, index + 3)
      const extracted = await Promise.allSettled(group.map(async (item) => draft(await load(item))))
      extracted.forEach((result, offset) => {
        if (result.status === 'fulfilled') results.push(result.value)
        else failures.push(label(group[offset]) + ' · ' + (result.reason instanceof TypeError ? '文件格式或编码无法读取。' :
          result.reason instanceof Error ? result.reason.message : '无法提取正文。'))
      })
    }
    setDrafts(results)
    setErrors(failures)
  }

  const previewUrls = (urls: string[]) => preview([...new Set(urls)], (url) => url,
    (url) => request<Remote>('/api/import', { url }))

  async function openFeed(url: string) {
    const result = await request<Feed>('/api/import/feed', { url })
    setFeed(result)
    setSelected([])
    setDrafts([])
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void work(async () => {
      if (mode === 'url' && !drafts.length) {
        await previewUrls(address.trim().split(/\s+/).filter(Boolean))
        return
      }
      if (mode === 'feed' && !drafts.length) {
        if (feed && selected.length) await previewUrls(selected)
        else await openFeed(feedAddress)
        return
      }
      const items = mode === 'paste' ? [{
        ...draft({ title: title.trim(), paragraphs: parsePlain(body).paragraphs }),
        category: category.trim(), level: level || estimate?.level || levels[0],
      }] : drafts
      const { saved, duplicates } = await saveArticles(items)
      if (!saved.length) { setErrors([duplicates ? '这些文章已有记录，未重复导入。' : '请选择要导入的文章。']); return }
      notify(duplicates ? '已导入 ' + saved.length + ' 篇，跳过 ' + duplicates + ' 篇重复文章。' :
        saved.length === 1 ? '文章已导入' : '已导入 ' + saved.length + ' 篇文章')
      close()
      navigate(saved.length === 1 ? '/read/' + saved[0].id : '/library')
    })
  }

  function edit(key: string, changes: Partial<Draft>) {
    setDrafts((previous) => previous.map((item) => item.key === key ? { ...item, ...changes } : item))
  }

  return <Modal title="导入文章" onClose={busy ? () => {} : close} className="article-import-modal">
    <form className="form-stack" onSubmit={submit}>
      <div className="segmented import-modes" aria-label="导入方式">{modes.map(([key, Icon, label]) =>
        <button key={key} type="button" aria-pressed={mode === key} disabled={busy} onClick={() => changeMode(key)}><Icon size={16} />{label}</button>)}</div>

      {mode === 'paste' && <>
        <label>文章标题<input required maxLength={300} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>英文正文<textarea rows={6} required value={body} maxLength={150000}
          placeholder="粘贴英文文章，段落之间可留一空行。" onChange={(event) => { setBody(event.target.value); setLevel('') }} /></label>
        {estimate && <><div className="form-row">
          <label>分类<input value={category} maxLength={60} onChange={(event) => setCategory(event.target.value)} /></label>
          <label>阅读难度<select value={level || estimate.level} onChange={(event) => setLevel(event.target.value as Article['level'])}>
            {levels.map((item) => <option key={item}>{item}</option>)}</select></label></div>
          <p className="muted small">自动估计 {estimate.level} · {estimate.words} 词 · 平均句长 {estimate.average} 词</p></>}
      </>}

      {mode === 'file' && <label className="upload-target"><Upload size={22} />选择 UTF-8 TXT、Markdown、PDF 或 DOCX 文件
        <input type="file" multiple accept=".txt,.md,.pdf,.docx" disabled={busy} onChange={(event) => {
          const input = event.currentTarget
          const files = [...input.files ?? []]
          if (!files.length) return
          setDrafts([])
          void work(async () => {
            const { readDocument } = await import('./document-import')
            await preview(files, (file) => file.name, readDocument)
          }).finally(() => { input.value = '' })
        }} /><small>最多 12 个文件。PDF 需有可选中的文字。</small></label>}

      {mode === 'url' && <label>文章网址<textarea rows={3} required value={address} disabled={busy}
        placeholder="https://example.org/article" onChange={(event) => { setAddress(event.target.value); setDrafts([]) }} />
        <span className="muted small">支持多篇公开文章，每行一个网址。</span></label>}

      {mode === 'feed' && <>
        <label>订阅地址<input type="url" value={feedAddress} required disabled={busy} placeholder="https://example.org/feed.xml"
          onChange={(event) => { setFeedAddress(event.target.value); setFeed(undefined); setDrafts([]); setSelected([]) }} /></label>
        {subscriptions.length > 0 && <div className="subscription-list" aria-label="已保存的订阅">{subscriptions.map((item) =>
          <div key={item.id}><button type="button" className="text-button" disabled={busy} onClick={() => {
            setFeedAddress(item.url)
            void work(() => openFeed(item.url))
          }}><Rss size={14} />{item.title}</button>
            <button type="button" className="icon-button compact" aria-label={'移除订阅 ' + item.title}
              onClick={() => void work(async () => { await db.subscriptions.delete(item.id) })}><Trash2 size={15} /></button></div>)}</div>}
        {feed && <section className="subscription-preview" aria-label="订阅文章">
          <div><strong>{feed.title}</strong><button type="button" className="text-button" disabled={busy || subscriptions.some((item) => item.url === feed.url)}
            onClick={() => void work(async () => {
              if (await db.subscriptions.count() >= 100) throw new Error('最多可保存 100 个订阅。')
              await db.subscriptions.put({ id: crypto.randomUUID(), url: feed.url, title: feed.title, created: Date.now() })
              notify('订阅已保存')
            })}>{subscriptions.some((item) => item.url === feed.url) ? '已保存订阅' : '保存订阅'}</button></div>
          {feed.articles.length ? <ul>{feed.articles.map((article, index) => <li key={article.url + index}>
            <label><input type="checkbox" disabled={busy} checked={selected.includes(article.url)} onChange={(event) => {
              setDrafts([])
              setSelected((previous) => event.target.checked ? [...previous, article.url] : previous.filter((item) => item !== article.url))
            }} /><span>{article.title}</span></label></li>)}</ul> : <p className="muted">这个订阅暂时没有可选文章。</p>}
        </section>}
      </>}

      {drafts.length > 0 && <div className="import-drafts" aria-label="文章预览">{drafts.map((item, index) => {
        const duplicate = known.sources.has(sourceKey(item.source)) || known.texts.has(textKey(item.paragraphs))
        return <section className="import-draft" key={item.key}>
          {drafts.length > 1 && <label className="import-draft-check"><input type="checkbox" checked={item.selected}
            onChange={(event) => edit(item.key, { selected: event.target.checked })} />选择第 {index + 1} 篇
            {duplicate && <span className="muted small">文库已有记录</span>}</label>}
          <label>文章标题<input required={item.selected} disabled={busy || !item.selected} maxLength={300} value={item.title}
            onChange={(event) => edit(item.key, { title: event.target.value })} /></label>
          <div className="form-row"><label>分类<input maxLength={60} value={item.category} disabled={busy || !item.selected}
            onChange={(event) => edit(item.key, { category: event.target.value })} /></label>
            <label>阅读难度<select value={item.level} disabled={busy || !item.selected}
              onChange={(event) => edit(item.key, { level: event.target.value as Article['level'] })}>{levels.map((value) => <option key={value}>{value}</option>)}</select></label></div>
          {drafts.length === 1 && duplicate && <p className="muted small">文库已有相同的文章记录。</p>}
          <blockquote className="import-preview" lang="en">{item.paragraphs.join(' ').slice(0, 320)}</blockquote>
        </section>
      })}</div>}
      {errors.length > 0 && <ul className="error import-errors" role="alert">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
      <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>取消</button>
        <button type="submit" className="button primary" disabled={busy || (mode === 'file' && !drafts.length) || (drafts.length > 0 && !drafts.some((item) => item.selected))}>
          {busy ? '处理中…' : drafts.length > 1 ? '导入所选文章' : mode === 'url' && !drafts.length ? '提取正文' :
            mode === 'feed' && !drafts.length ? (selected.length ? '预览所选文章' : '读取订阅') : '导入并阅读'} <ArrowRight size={17} />
        </button>
      </div>
    </form>
  </Modal>
}
