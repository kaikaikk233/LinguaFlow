import { lazy, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpen, ChartNoAxesColumnIncreasing, LibraryBig, Settings2, Tags } from 'lucide-react'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router'
import '@fontsource-variable/inter'
import '@fontsource-variable/newsreader'
import './styles.css'
import { Library } from './library'
import { Empty, WorkspaceProvider } from './ui'

const Reader = lazy(() => import('./reader').then((module) => ({ default: module.Reader })))
const Words = lazy(() => import('./words').then((module) => ({ default: module.Words })))
const Stats = lazy(() => import('./stats').then((module) => ({ default: module.Stats })))
const Settings = lazy(() => import('./settings').then((module) => ({ default: module.Settings })))

const navigation = [
  ['/', LibraryBig, '文章库'],
  ['/words', Tags, '生词本'],
  ['/stats', ChartNoAxesColumnIncreasing, '学习统计'],
  ['/settings', Settings2, '设置'],
] as const

function Shell() {
  const location = useLocation()
  const reader = location.pathname.startsWith('/read/')
  useEffect(() => {
    if (!reader) window.scrollTo(0, 0)
    const name = navigation.find(([path]) => path === location.pathname)?.[2] ?? '阅读'
    document.title = name + ' · LinguaFlow'
  }, [location.pathname, reader])
  return <>
    <a className="skip" href="#content">跳转到主要内容</a>
    <header className="site-header">
      <div className="site-header-inner">
        <Link to="/" className="brand"><span><BookOpen size={21} strokeWidth={1.9} /></span>LinguaFlow<i /></Link>
        <nav aria-label="主要导航">{navigation.map(([path, Icon, label]) =>
          <NavLink end key={path} to={path} className={reader && path === '/' ? 'in-reader' : undefined}><Icon size={17} />{label}</NavLink>)}</nav>
        <span className="header-caption">外刊学习助手</span>
      </div>
    </header>
    <div id="content" tabIndex={-1}>
      <Suspense fallback={<main className="page"><p className="muted" role="status">正在加载…</p></main>}>
        <Routes>
          <Route path="/" element={<Library />} />
          <Route path="/read/:id" element={<Reader />} />
          <Route path="/words" element={<Words />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<main className="page"><Empty title="找不到这个页面" detail="可以回到文章库继续学习。" link={['/', '返回文章库']} /></main>} />
        </Routes>
      </Suspense>
    </div>
    {!reader && <footer className="site-footer"><span>LinguaFlow</span><span>阅读与学习记录保存在此设备</span></footer>}
  </>
}

createRoot(document.getElementById('root')!).render(<BrowserRouter><WorkspaceProvider><Shell /></WorkspaceProvider></BrowserRouter>)
