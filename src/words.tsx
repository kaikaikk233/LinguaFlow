import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Search, Trash2, Volume2 } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { allArticles, db, mastery, ratings, recordReview, useLocal, type Article, type Dictionary, type Rating, type Word } from './data'
import { lookupDictionary, useSpeech } from './reader-tools'
import { Empty, Modal, PageHeading, useWorkspace } from './ui'

const formatDue = (time: number) => new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(time)

function WordEditor({ word, close }: { word: Word; close: () => void }) {
  const [note, setNote] = useState(word.note)
  const [status, setStatus] = useState(word.status)
  const [busy, setBusy] = useState(false)
  const { notify } = useWorkspace()
  return <Modal title={'编辑词条 · ' + word.term} onClose={() => !busy && close()}>
    <form className="form-stack" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      try { await db.words.update(word.id, { note: note.trim(), status }); notify('词条已更新'); close() }
      catch { notify('保存失败，请重试。', true) } finally { setBusy(false) }
    }}>
      <blockquote className="reading-quote" lang="en">{word.context}</blockquote>
      <label>掌握度<select aria-label="掌握度" value={status} onChange={(e) => setStatus(e.target.value as Word['status'])}>
        {mastery.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>备注<textarea rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="添加自己的释义或记忆方法…" /></label>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close} disabled={busy}>取消</button>
        <button className="button primary" disabled={busy}>保存修改</button></div>
    </form>
  </Modal>
}

function ReviewCard({ word, submit, busy }: { word: Word; submit: (rating: Rating) => void; busy: boolean }) {
  const [revealed, setRevealed] = useState(false)
  const [entry, setEntry] = useState<Dictionary>()
  const [loading, setLoading] = useState(false)
  const [warning, setWarning] = useState('')
  const speech = useSpeech(useWorkspace().preferences)
  useEffect(() => {
    if (!revealed || !/^[a-z][a-z'-]{0,79}$/.test(word.term)) return
    const controller = new AbortController()
    setLoading(true)
    void lookupDictionary(word.term, false, controller.signal).then(({ entry, warning }) => {
      setEntry(entry)
      setWarning(warning ?? '')
    }).catch(() => {}).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [revealed, word.term])
  return <section className="review-card">
    <div className="review-term"><h2 lang="en">{word.term}</h2>{speech.supported &&
      <button className="icon-button" aria-label="朗读词条" onClick={() => speech.start([word.term], 'selection')}><Volume2 size={20} /></button>}</div>
    {speech.error && <p className="error">{speech.error}</p>}
    {!revealed ? <><p className="muted">先回想这个词在原文中的意思。</p>
      <button className="button primary" onClick={() => setRevealed(true)}>显示原句与释义 <ArrowRight size={16} /></button></> :
      <div className="review-answer">
        <blockquote className="reading-quote" lang="en">{word.context}</blockquote>
        {word.note && <p>{word.note}</p>}
        {loading && <p className="muted small" role="status">正在查询释义…</p>}
        {warning && <p className="muted small">{warning}</p>}
        {entry?.definitions.slice(0, 3).map((item, i) => <p key={i}><span className="tag">{item.pos}</span>
          {item.translations.length ? item.translations.join('、') + ' · ' : ''}{item.definition}</p>)}
        {entry && <p className="small muted">{entry.offline ? 'LinguaFlow 离线演示词条' :
          <><a href={entry.source} target="_blank" rel="noreferrer">Wiktionary</a> · <a href="https://freedictionaryapi.com/" target="_blank" rel="noreferrer">FreeDictionaryAPI.com</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a></>}</p>}
        <div className="rating-buttons">{ratings.map((rating) => <button key={rating} className="button secondary" disabled={busy}
          onClick={() => submit(rating)}>{rating}</button>)}</div>
      </div>}
  </section>
}

function Review({ words, now, close }: { words: Word[]; now: number; close: () => void }) {
  const { notify } = useWorkspace()
  const [graded, setGraded] = useState<{ term: string; rating: Rating; due: number }[]>([])
  const [busy, setBusy] = useState(false)
  const queue = words.filter((word) => word.due <= now && !graded.some((item) => item.term === word.id))
    .sort((a, b) => a.due - b.due)
  const active = queue[0]
  async function submit(rating: Rating) {
    if (!active || busy) return
    setBusy(true)
    try {
      const result = await recordReview(active.id, rating)
      if (result) setGraded((current) => [...current, { term: active.id, rating, due: result.due }])
    } catch { notify('无法保存复习结果，请重试。', true) }
    finally { setBusy(false) }
  }
  return <main className="page narrow review-page">
    <button className="back-link" onClick={close}><ArrowLeft size={17} />返回生词本</button>
    <PageHeading title="今日复习" />
    <div className="review-progress">
      <p>剩余 {queue.length} 张 <span aria-hidden="true">·</span> 已完成 {graded.length} 张</p>
      {queue.length + graded.length > 0 && <progress max={queue.length + graded.length} value={graded.length} aria-label="复习进度" />}
    </div>
    {active ? <ReviewCard key={active.id} word={active} submit={(rating) => void submit(rating)} busy={busy} />
      : <Empty title={graded.length ? '本轮复习已完成' : '今日暂无到期卡片'} detail={graded.length ? '下次复习时间已按你的记忆反馈更新。' : '收藏新词后可立即进行第一次复习。'} />}
    {graded.length > 0 && <section className="study-section"><h2>本轮结果</h2>
      <div className="review-results">{[...graded].reverse().map((result) => <div key={result.term}>
        <strong lang="en">{result.term}</strong><span>{result.rating}</span><small>下次 {formatDue(result.due)}</small>
      </div>)}</div></section>}
  </main>
}

export function Words() {
  const [params, setParams] = useSearchParams()
  const reviewing = params.get('review') === '1'
  const words = useLocal(() => db.words.toArray(), [], [] as Word[])
  const articles = allArticles(useLocal(() => db.articles.toArray(), [], [] as Article[]))
  const articleById = new Map(articles.map((article) => [article.id, article]))
  const [search, setSearch] = useState('')
  const [state, setState] = useState('')
  const [category, setCategory] = useState('')
  const [now, setNow] = useState(Date.now())
  const [editing, setEditing] = useState<Word>()
  const [removing, setRemoving] = useState<Word>()
  const [busy, setBusy] = useState(false)
  const { notify } = useWorkspace()
  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 10000)
    return () => window.clearInterval(timer)
  }, [words, reviewing])
  const due = words.filter((item) => item.due <= now).length
  const categories = [...new Set(words.map((item) => articleById.get(item.articleId)?.category).filter(Boolean) as string[])]
  const filtered = words.filter((word) => (!state || word.status === state) &&
    (!category || articleById.get(word.articleId)?.category === category) &&
    (word.term + ' ' + word.context + ' ' + word.note).toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => b.created - a.created)

  if (reviewing) return <Review words={words} now={now} close={() => setParams({})} />
  return <main className="page words-page">
    <PageHeading title="生词本" />
    <section className="vocab-banner" aria-label="复习概览">
      <div className="vocab-count"><strong>{due}</strong><div><h2>张待复习</h2>
        <p>已收藏 {words.length} 个词条 <span aria-hidden="true">·</span> 已掌握 {words.filter((item) => item.status === '已掌握').length} 个</p></div></div>
      <button className="button primary" onClick={() => setParams({ review: '1' })}>开始复习 <ArrowRight size={16} /></button>
    </section>
    <div className="collection-filter words-filter"><label className="search"><Search size={17} /><input type="search" aria-label="搜索生词" placeholder="搜索单词、原句或备注" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <div className="filter-fields"><select aria-label="掌握度筛选" value={state} onChange={(e) => setState(e.target.value)}>
        <option value="">全部掌握度</option>{mastery.map((item) => <option key={item}>{item}</option>)}</select>
      <select aria-label="生词分类筛选" value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">全部分类</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></div>
    </div>
    {filtered.length ? <div className="word-list">{filtered.map((word) => {
      const article = articleById.get(word.articleId)
      return <article className="word-card" key={word.id}>
        <div className="word-card-top"><div><h2 lang="en">{word.term}</h2><span className="word-status" data-status={word.status}>{word.status}</span></div>
          <div><button className="text-button" onClick={() => setEditing(word)}>编辑</button>
            <button className="icon-button" aria-label={'删除词条 ' + word.term} onClick={() => setRemoving(word)}><Trash2 size={17} /></button></div></div>
        <blockquote lang="en">{word.context}</blockquote>{word.note && <p>{word.note}</p>}
        <div className="word-card-footer">
          {article && <Link to={'/read/' + encodeURIComponent(article.id) + '?p=' + word.paragraph}>{article.title}<ArrowUpRight size={14} /></Link>}
          <span>添加于 {new Intl.DateTimeFormat('zh-CN').format(word.created)}</span><span>{word.due <= now ? '待复习' : '下次 ' + formatDue(word.due)}</span>
          {word.reviews > 0 && <span>已复习 {word.reviews} 次 · 最近：{word.lastResult}</span>}
        </div>
      </article>
    })}</div> : <Empty title={words.length ? '没有匹配的词条' : '生词本还是空的'} detail={words.length ? '试试清除筛选条件。' : '打开一篇文章，选中英文单词后点击「收藏」。'} link={words.length ? undefined : ['/', '去文章库']} />}
    {editing && <WordEditor word={editing} close={() => setEditing(undefined)} />}
    {removing && <Modal title={'删除词条 · ' + removing.term} onClose={() => !busy && setRemoving(undefined)}>
      <p>这将删除该词的备注及下次复习时间。已记录的学习活动会保留。</p>
      <div className="modal-actions"><button className="button secondary" disabled={busy} onClick={() => setRemoving(undefined)}>取消</button>
        <button className="button danger" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await db.words.delete(removing.id); setRemoving(undefined); notify('词条已删除') }
          catch { notify('删除失败，请重试。', true) } finally { setBusy(false) }
        }}>确认删除</button></div>
    </Modal>}
  </main>
}
