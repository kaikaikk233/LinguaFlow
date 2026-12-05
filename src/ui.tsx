import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, CircleAlert, X } from 'lucide-react'
import { db, defaults, useLocal, type Preferences } from './data'
import { Link } from 'react-router'

export type AiConfig = { baseUrl: string; model: string; apiKey: string }
export type AiMode = 'context' | 'sentence'
export type AiResult = { meaning: string; usage: string; difference: string; example: string } |
  { translation: string; structure: string; clauses: string[]; phrases: string[] }
export async function request<T>(url: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, ...(data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }) })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || '服务暂不可用。')
  return result
}

type Workspace = {
  preferences: Preferences; savePreferences: (updates: Partial<Preferences>) => void
  config?: AiConfig; configure: (config?: AiConfig) => void; serverAi: boolean
  notify: (message: string, error?: boolean) => void
}
const Context = createContext<Workspace | undefined>(undefined)
export function useWorkspace() {
  const context = useContext(Context)
  if (!context) throw new Error('Workspace is missing')
  return context
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const persisted = useLocal(async () => (await db.preferences.get('reader')) ?? defaults, [], defaults)
  const [pending, setPending] = useState<Preferences>()
  const preferences = pending ?? persisted
  const preferenceQueue = useRef(Promise.resolve())
  const [config, configure] = useState<AiConfig>()
  const [serverAi, setServerAi] = useState(false)
  const [toast, setToast] = useState<{ message: string; error: boolean; time: number }>()
  const notify = (message: string, error = false) => setToast({ message, error, time: Date.now() })
  useEffect(() => {
    const cancel = new AbortController()
    void request<{ ai: boolean }>('/api/status', undefined, cancel.signal).then((data) => setServerAi(data.ai)).catch(() => {})
    const storageError = () => notify('无法读取本地数据，请确认浏览器允许 IndexedDB。', true)
    window.addEventListener('storage-error', storageError)
    return () => { cancel.abort(); window.removeEventListener('storage-error', storageError) }
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(undefined), 4200)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = preferences.theme
    const paper = getComputedStyle(root).getPropertyValue('--bg').trim()
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper)
  }, [preferences.theme])

  function savePreferences(updates: Partial<Preferences>) {
    const value = { ...preferences, ...updates, id: 'reader' } as const
    setPending(value)
    preferenceQueue.current = preferenceQueue.current.then(() => db.transaction('rw', db.preferences, async () => {
      const latest = await db.preferences.get('reader')
      await db.preferences.put({ ...(latest ?? defaults), ...updates, id: 'reader' })
    })).catch(() => notify('偏好设置未能保存。', true)).finally(() => {
      setPending((current) => current === value ? undefined : current)
    })
  }

  return <Context.Provider value={{ preferences, savePreferences, config, configure, serverAi, notify }}>
    {children}
    {toast && <div className="toast" role={toast.error ? 'alert' : 'status'}>
      {toast.error ? <CircleAlert size={19} /> : <Check size={19} />}{toast.message}
      <button type="button" className="icon-button" aria-label="关闭提示" onClick={() => setToast(undefined)}><X size={17} /></button>
    </div>}
  </Context.Provider>
}

export function PageHeading({ title }: { title: string }) {
  return <header className="page-heading"><h1>{title}</h1></header>
}

export function Empty({ title, detail, link }: { title: string; detail: string; link?: [string, string] }) {
  return <div className="empty"><h2>{title}</h2><p>{detail}</p>
    {link && <Link className="button secondary" to={link[0]}>{link[1]} <ArrowRight size={16} /></Link>}
  </div>
}

export function Modal({ title, children, onClose, id, className, closeLabel = '关闭' }: {
  title: string; children: ReactNode; onClose: () => void; id?: string; className?: string; closeLabel?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    const previous = document.activeElement
    element?.showModal()
    return () => {
      if (element?.open) element.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={dialog} id={id} className={className ? 'modal ' + className : 'modal'} aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); onClose() }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top || event.clientY >= bounds.bottom) onClose()
    }}>
    <header className="modal-header"><h2 id={titleId}>{title}</h2>
      <button className="icon-button" type="button" aria-label={closeLabel} onClick={onClose}><X size={19} /></button>
    </header>
    <div className="modal-content">{children}</div>
  </dialog>
}

export function ReaderPreferences() {
  const { preferences, savePreferences } = useWorkspace()
  return <div className="preference-controls">
    <label>字号 <span className="control-value" aria-hidden="true">{preferences.fontSize} px</span><input type="range" min="16" max="32"
      value={preferences.fontSize} onChange={(e) => savePreferences({ fontSize: +e.target.value })} /></label>
    <label>行距 <span className="control-value" aria-hidden="true">{preferences.lineHeight.toFixed(1)}</span><input type="range" min="1.4" max="2.4" step=".1"
      value={preferences.lineHeight} onChange={(e) => savePreferences({ lineHeight: +e.target.value })} /></label>
    <label>正文宽度 <span className="control-value" aria-hidden="true">{preferences.width} px</span><input type="range" min="500" max="850" step="10"
      value={preferences.width} onChange={(e) => savePreferences({ width: +e.target.value })} /></label>
    <fieldset><legend>阅读主题</legend><div className="theme-picker">
      {([['light', '浅色'], ['sepia', '护眼'], ['dark', '深色']] as const).map(([theme, label]) =>
        <button type="button" key={theme} className={'theme-swatch ' + theme} aria-pressed={theme === preferences.theme}
          onClick={() => savePreferences({ theme })}><span lang="en" aria-hidden="true">Aa</span>{label}</button>)}
    </div></fieldset>
  </div>
}
