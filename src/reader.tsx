import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, AudioLines, BookA, Bookmark, Check, CircleCheck, FilePenLine, Highlighter, PanelRight, Pause, Play, Settings2, Sparkles, Square, Volume2, X } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { db, estimateDifficulty, finishArticle, levels, normalizeTerm, saveProgress, useLocal, type Article, type Dictionary, type Note, type Progress, type Word } from './data'
import { examples } from './examples'
import { Cover } from './library'
import { Empty, Modal, ReaderPreferences, request, useWorkspace, type AiMode, type AiResult } from './ui'
import { lookupDictionary, readSelection, useSpeech, type Selection } from './reader-tools'

function Paragraph({ value, index, notes, open }: { value: string; index: number; notes: Note[]; open: (note: Note) => void }) {
  const highlights = notes.filter((note) => note.paragraph <= index && note.lastParagraph >= index).map((note) => ({
    note, from: note.paragraph === index ? note.start : 0, to: note.lastParagraph === index ? note.end : value.length,
  }))
  const boundaries = [...new Set([0, value.length, ...highlights.flatMap(({ from, to }) => [from, to])])].sort((a, b) => a - b)
  return <p data-paragraph={index} id={'p-' + index}>{boundaries.slice(0, -1).map((from, part) => {
    const to = boundaries[part + 1]
    const highlighted = highlights.find((item) => item.from <= from && item.to >= to)
    const content = value.slice(from, to)
    return highlighted ? <mark key={from} role="button" tabIndex={0} aria-label={'查看高亮笔记：' + content}
      onClick={() => { if (window.getSelection()?.isCollapsed) open(highlighted.note) }}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(highlighted.note) } }}>{content}</mark>
      : <span key={from}>{content}</span>
  })}</p>
}

function DictionaryPanel({ term, onClose, speak }: { term: string; onClose: () => void; speak: () => void }) {
  const [entry, setEntry] = useState<Dictionary>()
  const [attempts, retry] = useState(0)
  const [warning, setWarning] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true); setWarning('')
    void lookupDictionary(term, attempts > 0, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setEntry(result.entry); setWarning(result.warning ?? '')
    }).catch(() => {
      if (!controller.signal.aborted) setWarning('查询失败，请重试。')
    }).finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [term, attempts])
  return <Modal title="词典释义" onClose={onClose}>
    <div className="dictionary-title"><h3 lang="en">{entry?.word || term}</h3>
      <button className="icon-button" aria-label="朗读词条" onClick={speak}><Volume2 size={20} /></button></div>
    {entry?.ipa && <p className="dictionary-ipa">{entry.ipa}</p>}
    {busy && <p className="muted" role="status">正在查询词典…</p>}
    {warning && <div className="inline-notice" role="status">{warning} <button className="text-button" onClick={() => retry(attempts + 1)} disabled={busy}>重试</button></div>}
    {entry && <>
      <ol className="definitions">{entry.definitions.map((definition, index) => <li key={index}>
        <span className="tag">{definition.pos || '释义'}</span>
        {definition.translations.length > 0 && <strong>{definition.translations.join('、')}</strong>}
        <p lang="en">{definition.definition}</p>
      </li>)}</ol>
      {entry.offline ? <p className="muted small">来源为 LinguaFlow 原创离线演示词条。</p> :
        <p className="muted small"><a href={entry.source} target="_blank" rel="noreferrer">Wiktionary 词条</a> ·
          经 <a href="https://freedictionaryapi.com/" target="_blank" rel="noreferrer">FreeDictionaryAPI.com</a> 提供 ·
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer"> CC BY-SA 4.0</a></p>}
    </>}
  </Modal>
}

function AiPanel({ selection, mode, close }: { selection: Selection; mode: AiMode; close: () => void }) {
  const { config } = useWorkspace()
  const [result, setResult] = useState<AiResult>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    setError(''); setBusy(true); setResult(undefined)
    void request<AiResult>('/api/ai', { mode, config, selection: selection.quote, sentence: selection.sentence, nearby: selection.nearby }, controller.signal)
      .then(setResult).catch((failure) => { if (!controller.signal.aborted) setError(failure.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [selection, mode, config, attempt])
  const sections: [string, string | string[]][] = result && 'meaning' in result
    ? [['中文语境义', result.meaning], ['词性与用法', result.usage], ['与词典义的差异', result.difference], ['短例句', result.example]]
    : result && 'translation' in result ? [['自然中文翻译', result.translation], ['句子主干', result.structure],
      ['从句与修饰成分', result.clauses], ['重点词组', result.phrases]] : []
  return <Modal title={mode === 'context' ? 'AI 语境解释' : 'AI 长难句解析'} onClose={close}>
    <blockquote className="import-preview" lang="en">{selection.quote}</blockquote>
    {busy && <p className="muted" role="status">模型正在分析原文…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="analysis-sections">{sections.map(([label, value]) => <section key={label}><h3>{label}</h3>
      {Array.isArray(value) ? value.length ? <ul>{value.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>此处无重点词组。</p> : <p>{value}</p>}
    </section>)}</div>
    <div className="modal-actions"><button className="button secondary" disabled={busy} onClick={() => setAttempt(attempt + 1)}>
      <Sparkles size={16} />{error ? '重试' : '重新生成'}</button></div>
  </Modal>
}

function NoteEditor({ note, close }: { note: Note; close: () => void }) {
  const [draft, setDraft] = useState(note.note)
  const [busy, setBusy] = useState(false)
  const { notify } = useWorkspace()
  async function commit(remove = false) {
    setBusy(true)
    try {
      if (remove) await db.notes.delete(note.id)
      else await db.notes.put({ ...note, note: draft.trim() })
      notify(remove ? '已删除句子笔记' : '句子高亮已保存')
      close()
    } catch { notify('无法保存笔记，请重试。', true) }
    finally { setBusy(false) }
  }
  return <Modal title="句子笔记" onClose={() => !busy && close()}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); void commit() }}>
      <blockquote className="import-preview" lang="en">{note.quote}</blockquote>
      <label>备注<textarea rows={4} maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="写下你想记住的用法或理解…" /></label>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close} disabled={busy}>取消</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => void commit(true)}>删除高亮</button>
        <button type="submit" className="button primary" disabled={busy}>保存高亮与笔记</button>
      </div>
    </form>
  </Modal>
}

function ReaderContent({ article, initial, at }: { article: Article; initial?: Progress; at: number | null }) {
  const workspace = useWorkspace()
  const { preferences, savePreferences, notify } = workspace
  const notes = useLocal(() => db.notes.where('articleId').equals(article.id).toArray(), [article.id], [] as Note[])
  const words = useLocal(() => db.words.orderBy('id').toArray(), [], [] as Word[])
  const articleWords = words.filter((word) => word.articleId === article.id)
  const body = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState<Progress>(initial ?? { articleId: article.id, completed: false, lastRead: 0, paragraph: 0, percent: 0 })
  const position = useRef(progress)
  const [control, setControl] = useState<'style' | 'audio'>()
  const [sidebar, setSidebar] = useState(false)
  const [tab, setTab] = useState<'words' | 'notes'>('words')
  const [selection, setSelection] = useState<Selection>()
  const [lookup, setLookup] = useState<string>()
  const [ai, setAI] = useState<{ mode: AiMode; selection: Selection }>()
  const [editNote, setEditNote] = useState<Note>()
  const [summary, setSummary] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [savingWord, setSavingWord] = useState(false)
  const speech = useSpeech(preferences)
  const difficulty = useMemo(() => estimateDifficulty(article.paragraphs), [article.paragraphs])
  const hasAi = Boolean(workspace.config || workspace.serverAi)
  const term = selection ? normalizeTerm(selection.quote) : ''
  const singleWord = /^[a-z][a-z'-]{0,79}$/.test(term)
  const saveable = term.length > 0 && term.length <= 100 && term.split(' ').length <= 6
  const saved = words.some((word) => word.id === term)

  function dismissSelection() {
    window.getSelection()?.removeAllRanges()
    setSelection(undefined)
  }

  useEffect(() => {
    let scrollTimer = 0
    let saveTimer = 0
    let pending: Progress | undefined
    let running = false
    const persist = () => {
      if (!pending) return
      const value = pending
      pending = undefined
      void saveProgress(value).catch(() => window.dispatchEvent(new Event('storage-error')))
    }
    const anchor = 155
    const nodes = () => [...(body.current?.querySelectorAll<HTMLParagraphElement>('p[data-paragraph]') ?? [])]
    const measure = () => {
      if (!running) return
      const paragraphs = nodes()
      if (!paragraphs.length || paragraphs[0].getBoundingClientRect().top > window.innerHeight * 0.8) return
      const i = paragraphs.findIndex((node) => node.getBoundingClientRect().bottom > anchor)
      const index = i < 0 ? paragraphs.length - 1 : i
      const rect = paragraphs[index].getBoundingClientRect()
      const offset = Math.max(0, Math.min(1, (anchor - rect.top) / Math.max(1, rect.height)))
      const percent = Math.min(100, Math.round((index + offset) / paragraphs.length * 100))
      if (position.current.lastRead && position.current.paragraph === index && position.current.percent === percent &&
          Math.abs((position.current.offset ?? 0) - offset) < 0.05) return
      const value = { ...position.current, lastRead: Date.now(), paragraph: index, offset, percent }
      setProgress(value)
      position.current = value
      pending = value
      window.clearTimeout(saveTimer)
      saveTimer = window.setTimeout(persist, 160)
    }
    const onScroll = () => {
      setSelection(undefined)
      window.clearTimeout(scrollTimer)
      scrollTimer = window.setTimeout(measure, 70)
    }
    const frame = window.requestAnimationFrame(() => {
      const target = at ?? initial?.paragraph
      const offset = at === null ? initial?.offset ?? 0 : 0
      const node = target === undefined ? undefined : nodes()[target]
      if (node && (at !== null || target !== 0 || offset > 0)) {
        const rect = node.getBoundingClientRect()
        window.scrollTo(0, window.scrollY + rect.top + rect.height * offset - anchor)
      } else window.scrollTo(0, 0)
      running = true
    })
    window.addEventListener('scroll', onScroll, { passive: true })
    const onPageHide = () => {
      if (scrollTimer) measure()
      persist()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      onPageHide()
      window.cancelAnimationFrame(frame); window.clearTimeout(scrollTimer); window.clearTimeout(saveTimer)
      window.removeEventListener('scroll', onScroll); window.removeEventListener('pagehide', onPageHide)
    }
  }, [article.id, at, initial])

  useEffect(() => {
    let timer = 0
    const changed = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (body.current) setSelection(readSelection(body.current, article.paragraphs))
      }, 85)
    }
    document.addEventListener('selectionchange', changed)
    window.addEventListener('resize', changed)
    return () => { window.clearTimeout(timer); document.removeEventListener('selectionchange', changed); window.removeEventListener('resize', changed) }
  }, [article.paragraphs])

  useEffect(() => {
    if (!sidebar && !control) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (control) setControl(undefined)
      else setSidebar(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [sidebar, control])

  async function toggleWord() {
    if (!selection || !saveable) return
    setSavingWord(true)
    try {
      const added = await db.transaction('rw', db.words, async () => {
        if (await db.words.get(term)) { await db.words.delete(term); return false }
        const now = Date.now()
        await db.words.add({ id: term, term, articleId: article.id, paragraph: selection.paragraph, context: selection.sentence,
          created: now, note: '', status: '未掌握', due: now, interval: 0, reviews: 0, streak: 0 })
        return true
      })
      notify(added ? '已添加到生词本' : '已从生词本移除')
    } catch { notify('词条未能保存，请重试。', true) }
    finally { setSavingWord(false) }
  }

  function addHighlight() {
    if (!selection) return
    const id = [article.id, selection.paragraph, selection.lastParagraph, selection.start, selection.end].join(':')
    setEditNote(notes.find((note) => note.id === id) ?? {
      id, articleId: article.id, paragraph: selection.paragraph, lastParagraph: selection.lastParagraph,
      start: selection.start, end: selection.end, quote: selection.quote, note: '', created: Date.now(),
    })
    dismissSelection()
  }

  async function complete() {
    setFinishing(true)
    try {
      const finished = { ...position.current, completed: true, lastRead: Date.now() }
      await finishArticle(article, finished)
      position.current = finished
      setProgress(finished)
      setSummary(true)
      notify('阅读完成，已记录学习活动')
    } catch { notify('进度未能保存，请重试。', true) }
    finally { setFinishing(false) }
  }

  function startSpeech(values: string[], kind: 'article' | 'selection') {
    if (!speech.supported) { notify('此浏览器不支持原生朗读。', true); return }
    speech.start(values, kind)
  }

  return <>
    <div className="reader-toolbar"><div className="reader-toolbar-inner">
      <Link className="back-link" to="/"><ArrowLeft size={17} /> <span>文章库</span></Link>
      <div className="reader-progress"><span>{progress.completed ? '已完成' : '阅读进度'}</span><progress max={100} value={progress.completed ? 100 : progress.percent} aria-label="阅读进度" />
        <strong>{progress.completed ? 100 : progress.percent}%</strong></div>
      <div className="reader-actions">
        <button className="icon-button" aria-label="阅读排版" aria-expanded={control === 'style'}
          onClick={() => setControl(control === 'style' ? undefined : 'style')}><Settings2 size={19} /></button>
        <button className="icon-button" aria-label="朗读设置" aria-expanded={control === 'audio'}
          onClick={() => setControl(control === 'audio' ? undefined : 'audio')}><AudioLines size={20} /></button>
        <button className="icon-button" aria-label="学习侧栏" aria-expanded={sidebar}
          onClick={() => { setSidebar(!sidebar); setControl(undefined) }}><PanelRight size={19} /></button>
      </div>
      {control && <div className="reader-popover">
        <div className="popover-heading"><h2>{control === 'style' ? '阅读排版' : '原文朗读'}</h2>
          <button className="icon-button" aria-label="关闭阅读控制面板" onClick={() => setControl(undefined)}><X size={17} /></button></div>
        {control === 'style' ? <ReaderPreferences /> : speech.supported ? <div className="form-stack">
          <div className="audio-controls">
            <button className="button primary" onClick={() => speech.state !== 'idle' ? speech.toggle() : startSpeech(article.paragraphs, 'article')}>
              {speech.state === 'playing' ? <Pause size={16} /> : <Play size={16} />}
              {speech.state === 'playing' ? '暂停' : speech.state === 'paused' ? '继续' : '朗读全文'}</button>
            <button className="button secondary" disabled={speech.state === 'idle'} onClick={speech.stop}><Square size={15} />停止</button>
          </div>
          {speech.state !== 'idle' && <p className="muted small">{speech.kind === 'article' ? '全文朗读' : '选区朗读'} · {speech.state === 'paused' ? '已暂停' : '播放中'}</p>}
          <label>语速 <span className="control-value" aria-hidden="true">{preferences.speed.toFixed(2)}×</span><input type="range" min=".5" max="1.75" step=".05"
            value={preferences.speed} onChange={(e) => { const speed = +e.target.value; savePreferences({ speed }); speech.applySettings({ speed }) }} /></label>
          <label>英文声音<select aria-label="英文声音" value={speech.voices.some((voice) => voice.voiceURI === preferences.voice) ? preferences.voice : ''}
            onChange={(e) => { const voice = e.target.value; savePreferences({ voice }); speech.applySettings({ voice }) }}>
            <option value="">浏览器默认</option>{speech.voices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}
          </select></label>
          {speech.error && <p className="error" role="alert">{speech.error}</p>}
        </div> : <p className="muted">此浏览器不支持原生朗读。</p>}
      </div>}
    </div></div>
    {speech.error && control !== 'audio' && <div className="reader-message error" role="alert">{speech.error}</div>}
    <main className={'reader-layout' + (sidebar ? ' with-sidebar' : '')} style={{ '--reading-width': preferences.width + 'px' } as CSSProperties}>
      <article className="reader-article">
        <header className="reader-heading">
          <div className="eyebrow">{article.category} <span>·</span> {article.original ? '原创示例素材' : '本地导入'}</div>
          <h1 lang="en">{article.title}</h1>{article.original && <p>{article.summary}</p>}
          <div className="reader-meta"><label className="difficulty-label">难度
            <select aria-label="文章难度" value={article.level} onChange={async (e) => {
              const value = e.target.value as Article['level']
              try { await db.articles.put({ ...article, level: value }); notify('文章难度已更新') }
              catch { notify('无法更新文章难度，请重试。', true) }
            }}>{levels.map((level) => <option key={level}>{level}</option>)}</select></label>
            <span>{difficulty.words} 词</span><span>约 {Math.max(1, Math.ceil(difficulty.words / 130))} 分钟</span>
            {article.author && <span>{article.author}</span>}{article.published && <span>{article.published}</span>}
            {article.source && <a href={article.source} target="_blank" rel="noreferrer">查看来源 ↗</a>}
          </div>
          {!article.original && <p className="muted small">自动估计 {difficulty.level} · 平均句长 {difficulty.average} 词 · 长词 {difficulty.long}%</p>}
        </header>
        {article.original && <Cover article={article} className="reader-cover" />}
        <p className="selection-hint"><Highlighter size={15} /> 选中英文可查词、朗读，或保存句子笔记。</p>
        <div className="article-body" ref={body} lang="en"
          style={{ fontSize: preferences.fontSize + 'px', lineHeight: preferences.lineHeight }}>
          {article.paragraphs.map((value, index) => <Paragraph key={index} value={value} index={index} notes={notes} open={setEditNote} />)}
        </div>
        <footer className="reader-end"><p>{difficulty.words} 词 · {article.paragraphs.length} 段</p>
          {progress.completed ? <button className="button primary" onClick={() => setSummary(true)}><Check size={18} />查看学习小结</button> :
            <button className="button primary" disabled={finishing} onClick={() => void complete()}><CircleCheck size={18} />标记为已完成</button>}
        </footer>
      </article>
      {sidebar && <><button className="sidebar-scrim" aria-label="关闭学习侧栏" onClick={() => setSidebar(false)} />
        <aside className="learning-sidebar" aria-label="本篇学习记录">
          <div className="popover-heading"><h2>本篇学习记录</h2><button className="icon-button" aria-label="关闭学习侧栏" onClick={() => setSidebar(false)}><X size={18} /></button></div>
          <div className="segmented"><button aria-pressed={tab === 'words'} onClick={() => setTab('words')}>生词 {articleWords.length}</button>
            <button aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>笔记 {notes.length}</button></div>
          {tab === 'words' ? articleWords.length ? <ul className="sidebar-list">{articleWords.map((word) => <li key={word.id}><strong lang="en">{word.term}</strong><p lang="en">{word.context}</p></li>)}</ul>
            : <p className="muted">划选单词后收藏，本篇生词会显示在这里。</p>
            : notes.length ? <ul className="sidebar-list">{notes.map((note) => <li key={note.id}>
              <button className="text-button" onClick={() => setEditNote(note)}><FilePenLine size={15} />编辑笔记</button>
              <p lang="en">{note.quote}</p>{note.note && <small>{note.note}</small>}
            </li>)}</ul> : <p className="muted">选中原文并保存高亮，本篇笔记会显示在这里。</p>}
        </aside>
      </>}
    </main>
    {selection && !lookup && !editNote && !ai && !summary && <div className={'selection-menu ' + (selection.below ? 'below' : 'above')}
      style={{ '--selection-left': selection.left + 'px', '--selection-top': selection.top + 'px' } as CSSProperties}
      aria-label="划词工具" onPointerDown={(event) => event.preventDefault()}>
      <div className="selection-actions">
        <button disabled={!singleWord} title={singleWord ? '查询基础词典' : '词典仅支持单个英文词'}
          onClick={() => { setLookup(term); dismissSelection() }}><BookA size={16} />词典</button>
        <button disabled={!saveable || savingWord} aria-pressed={saved} onClick={toggleWord}><Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />{saved ? '已收藏' : '收藏'}</button>
        <button onClick={() => startSpeech([selection.quote], 'selection')}><Volume2 size={16} />发音</button>
        <button onClick={addHighlight}><Highlighter size={16} />笔记</button>
        <button disabled={!hasAi} title={hasAi ? undefined : '请在设置中配置 AI API'} onClick={() => {
          setAI({ mode: 'context', selection }); dismissSelection()
        }}><Sparkles size={16} />语境</button>
        <button disabled={!hasAi} title={hasAi ? undefined : '请在设置中配置 AI API'} onClick={() => {
          setAI({ mode: 'sentence', selection }); dismissSelection()
        }}><Sparkles size={16} />析句</button>
      </div>
      {!hasAi && <Link to="/settings" onPointerDown={(e) => e.stopPropagation()}>配置 AI 后可使用语境解释与析句 <ArrowRight size={12} /></Link>}
    </div>}
    {lookup && <DictionaryPanel key={lookup} term={lookup} onClose={() => setLookup(undefined)} speak={() => startSpeech([lookup], 'selection')} />}
    {editNote && <NoteEditor key={editNote.id} note={editNote} close={() => setEditNote(undefined)} />}
    {ai && <AiPanel mode={ai.mode} selection={ai.selection} close={() => setAI(undefined)} />}
    {summary && <Modal title="阅读学习小结" onClose={() => setSummary(false)}>
      <p className="summary-status"><CircleCheck size={20} />已完成《{article.title}》</p>
      <div className="summary-columns"><section><h3>本篇生词 · {articleWords.length}</h3>{articleWords.length ?
        <ul>{articleWords.map((word) => <li key={word.id} lang="en">{word.term}</li>)}</ul> : <p className="muted">暂无收藏。</p>}</section>
        <section><h3>高亮笔记 · {notes.length}</h3>{notes.length ?
          <ul>{notes.map((note) => <li key={note.id}><span lang="en">{note.quote}</span>{note.note && <p>{note.note}</p>}</li>)}</ul> : <p className="muted">暂无笔记。</p>}</section></div>
      <div className="modal-actions"><button className="button secondary" onClick={() => setSummary(false)}>返回阅读</button>
        <Link className="button primary" to="/words?review=1">开始复习 <ArrowRight size={16} /></Link></div>
    </Modal>}
  </>
}

export function Reader() {
  const id = useParams().id ?? ''
  const [params] = useSearchParams()
  const value = params.get('p')
  const paragraph = value !== null && /^\d+$/.test(value) ? Number(value) : null
  const example = examples.find((item) => item.id === id)
  const article = useLocal(() => db.articles.get(id), [id], undefined)
  const [loaded, setLoaded] = useState<{ id: string; exists: boolean; progress?: Progress }>()
  useEffect(() => {
    let active = true
    void Promise.all([db.articles.get(id), db.progress.get(id)]).then(([item, progress]) => {
      if (active) setLoaded({ id, exists: Boolean(item || example), progress })
    }).catch(() => { if (active) setLoaded({ id, exists: Boolean(example) }) })
    return () => { active = false }
  }, [id, example])
  if (loaded?.id !== id) return <main className="page"><p className="muted" role="status">正在打开文章…</p></main>
  const current = (article?.id === id ? article : undefined) ?? example
  if (!current && loaded.exists) return <main className="page"><p className="muted" role="status">正在加载正文…</p></main>
  if (!current) return <main className="page"><Empty title="文章不存在" detail="这篇文章可能已从本地删除。" link={['/', '返回文章库']} /></main>
  return <ReaderContent key={id} article={current} initial={loaded.progress} at={paragraph !== null && paragraph < current.paragraphs.length ? paragraph : null} />
}
