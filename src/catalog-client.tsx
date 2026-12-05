import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { db, useLocal, type Article } from './data'
import type { CatalogStatus } from './external-content'

type CatalogContext = {
  articles?: Article[]
  status?: CatalogStatus
  finished: boolean
  refreshing: boolean
  failed: boolean
  manualFailed: boolean
  refresh: (force?: boolean) => void
}
const Context = createContext<CatalogContext | undefined>(undefined)

export function CatalogProvider({ children }: { children: ReactNode }) {
  const articles = useLocal(() => db.catalog.toArray(), [], undefined as Article[] | undefined)
  const [status, setStatus] = useState<CatalogStatus>()
  const [finished, setFinished] = useState(false)
  const [refreshing, setRefreshing] = useState(true)
  const [failed, setFailed] = useState(false)
  const [manualFailed, setManualFailed] = useState(false)
  const active = useRef<AbortController | null>(null)
  const timer = useRef(0)
  const mounted = useRef(false)
  const requested = useRef(false)

  const refresh = useCallback(function refresh(force = false) {
    if (active.current || !mounted.current) return
    window.clearTimeout(timer.current)
    const controller = new AbortController()
    active.current = controller
    if (force) {
      requested.current = true
      setManualFailed(false)
      setRefreshing(true)
    }
    let nextDelay = 60_000
    let continues = false
    const report = (offline: boolean) => {
      setFailed(offline)
      if (requested.current) {
        setManualFailed(offline)
        requested.current = false
      }
    }
    void import('./external-content').then(({ syncDiscovery }) =>
      syncDiscovery(force, AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))).then((result) => {
      if (controller.signal.aborted) return
      setStatus(result)
      if (result.filling || result.updating || result.more) nextDelay = 3_500
      continues = requested.current && Boolean(result.updating)
      if (!continues) report(Boolean(result.sources.length) &&
        !result.sources.some((source) => source.status === 'ready' || source.status === 'pending'))
    }).catch(() => {
      if (!controller.signal.aborted) report(true)
    }).finally(() => {
      if (controller.signal.aborted) return
      active.current = null
      setFinished(true)
      setRefreshing(continues)
      timer.current = window.setTimeout(refresh, nextDelay)
    })
  }, [])

  useEffect(() => {
    mounted.current = true
    const connect = () => refresh()
    connect()
    window.addEventListener('online', connect)
    return () => {
      mounted.current = false
      active.current?.abort()
      active.current = null
      window.clearTimeout(timer.current)
      window.removeEventListener('online', connect)
    }
  }, [refresh])

  return <Context.Provider value={{ articles, status, finished, refreshing, failed, manualFailed, refresh }}>{children}</Context.Provider>
}

export function useCatalog() {
  const context = useContext(Context)
  if (!context) throw new Error('CatalogProvider is missing')
  return context
}
