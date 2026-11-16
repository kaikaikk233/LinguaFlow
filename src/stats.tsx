import { useEffect, useState } from 'react'
import { BookOpen, BookmarkCheck, CalendarDays, ChevronLeft, ChevronRight, Flame, Layers3, Text } from 'lucide-react'
import { dateKey, db, ratings, streakDays, useLocal, type StudyEvent, type Word } from './data'
import { PageHeading } from './ui'

function monthStart(year: number, month: number) { return new Date(year, month, 1) }

export function Stats() {
  const events = useLocal(() => db.events.orderBy('at').reverse().toArray(), [], [] as StudyEvent[])
  const words = useLocal(() => db.words.toArray(), [], [] as Word[])
  const [now, setNow] = useState(() => new Date())
  const [month, setMonth] = useState(() => monthStart(now.getFullYear(), now.getMonth()))
  const [selected, setSelected] = useState<string>()
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000)
    return () => window.clearInterval(timer)
  }, [])
  const days = new Map<string, number>()
  for (const event of events) {
    const date = dateKey(event.at)
    days.set(date, (days.get(date) ?? 0) + 1)
  }
  const completed = events.filter((event) => event.type === 'read')
  const reviews = events.filter((event) => event.type === 'review')
  const cells = Array.from({ length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() },
    (_, index) => new Date(month.getFullYear(), month.getMonth(), index + 1))
  const stats = [
    [Flame, streakDays(events, now), '连续学习天数'], [BookOpen, completed.length, '已读文章'],
    [Text, completed.reduce((total, event) => total + event.amount, 0).toLocaleString('zh-CN'), '累计阅读词数'],
    [BookmarkCheck, words.filter((word) => word.status === '已掌握').length, '已掌握词汇'],
  ] as const
  const recent = (selected ? events.filter((event) => dateKey(event.at) === selected) : events).slice(0, 12)
  return <main className="page">
    <PageHeading kicker="STUDY JOURNAL" title="学习统计" detail="回看完成的阅读、复习和每一个学习日。" />
    <div className="stats-grid">{stats.map(([Icon, value, label]) =>
      <article className="stat-tile" key={label}><Icon size={20} /><strong>{value}</strong><span>{label}</span></article>)}</div>
    <div className="stats-layout">
      <section className="panel calendar">
        <h2><CalendarDays size={19} />打卡日历</h2>
        <div className="calendar-header"><button className="icon-button" aria-label="上一个月"
          onClick={() => { setMonth(monthStart(month.getFullYear(), month.getMonth() - 1)); setSelected(undefined) }}><ChevronLeft size={18} /></button>
          <strong>{month.getFullYear()} 年 {month.getMonth() + 1} 月</strong>
          <button className="icon-button" aria-label="下一个月"
            onClick={() => { setMonth(monthStart(month.getFullYear(), month.getMonth() + 1)); setSelected(undefined) }}><ChevronRight size={18} /></button></div>
        <div className="calendar-grid">
          {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span className="weekday" key={day}>{day}</span>)}
          {Array.from({ length: (month.getDay() + 6) % 7 }, (_, index) => <span key={'empty:' + index} />)}
          {cells.map((date) => {
            const key = dateKey(date)
            return <button key={key} className={(days.has(key) ? 'active-day ' : '') + (key === dateKey(now) ? 'today' : '')}
              aria-label={key + (days.has(key) ? ' 已打卡 ' + days.get(key) + ' 次' : '')} aria-pressed={key === selected}
              onClick={() => setSelected(key === selected ? undefined : key)}>{date.getDate()}</button>
          })}
        </div>
        <p className="calendar-legend"><i />已完成阅读或复习</p>
      </section>
      <section className="panel activity">
        <h2>{selected ? selected + ' 学习记录' : '近期学习记录'}</h2>
        {recent.length ? <ul>{recent.map((event) => <li key={event.id}>
          <span className="activity-icon">{event.type === 'read' ? <BookOpen size={16} /> : <Layers3 size={16} />}</span>
          <div><strong>{event.label}</strong><small>{event.type === 'read' ? '完成阅读 · ' + event.amount + ' 词' : '完成复习 · ' + event.result}</small></div>
          <time dateTime={new Date(event.at).toISOString()}>{dateKey(event.at)}</time>
        </li>)}</ul> : <p className="muted">还没有学习记录。完成一篇文章或一张复习卡后，这里会显示对应活动。</p>}
        <section className="review-stats"><h3>复习反馈 · {reviews.length} 次</h3><div>{ratings.map((rating) =>
          <span key={rating}>{rating} <strong>{reviews.filter((event) => event.result === rating).length}</strong></span>)}</div></section>
        <section className="review-stats"><h3>词汇掌握 · {words.length} 个</h3><div>{(['未掌握', '学习中', '已掌握'] as const).map((level) =>
          <span key={level}>{level} <strong>{words.filter((word) => word.status === level).length}</strong></span>)}</div></section>
      </section>
    </div>
  </main>
}
