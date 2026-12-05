import { useRef, useState, type FormEvent } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Link2 } from 'lucide-react'
import { exportBackup, parseBackup, restoreBackup, type Backup } from './data'
import { Modal, PageHeading, ReaderPreferences, request, useWorkspace, type AiConfig } from './ui'

export function Settings() {
  const { config, configure, serverAi, notify } = useWorkspace()
  const [draft, setDraft] = useState<AiConfig>(config ?? { baseUrl: '', model: '', apiKey: '' })
  const [test, setTest] = useState<'idle' | 'busy' | 'success' | 'error'>('idle')
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Backup>()
  const [fileBusy, setFileBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const complete = Boolean(draft.baseUrl.trim() && draft.model.trim() && draft.apiKey.trim())

  function validated() {
    let url: URL
    try { url = new URL(draft.baseUrl.trim()) } catch { throw new Error('请输入完整的 API Base URL。') }
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) {
      throw new Error('请输入不含参数和认证信息的 HTTPS Base URL。')
    }
    return { baseUrl: String(url).replace(/\/$/, ''), model: draft.model.trim(), apiKey: draft.apiKey.trim() }
  }

  async function testConnection() {
    setTest('busy'); setError('')
    try {
      await request('/api/ai', { mode: 'test', config: complete ? validated() : undefined })
      setTest('success')
    } catch (failure) { setError((failure as Error).message); setTest('error') }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    try { configure(validated()); notify('AI 配置已在本次会话启用'); setError('') }
    catch (failure) { setError((failure as Error).message) }
  }

  async function download() {
    setFileBusy(true)
    try {
      const backup = await exportBackup()
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'linguaflow-backup-' + new Date().toISOString().slice(0, 10) + '.json'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      notify('已生成学习数据备份')
    } catch { notify('备份未能导出，请重试。', true) } finally { setFileBusy(false) }
  }

  return <main className="page settings-page">
    <PageHeading title="设置" />
    <div className="settings-layout">
      <section className="settings-section">
        <header className="settings-label"><h2>阅读偏好</h2><p>应用到每篇文章，保存在当前浏览器。</p></header>
        <div className="settings-fields"><ReaderPreferences /></div>
      </section>
      <section className="settings-section">
        <header className="settings-label">
          <h2>AI API</h2>
          <span className="settings-service-status" data-enabled={Boolean(config || serverAi)}>{config ? '会话已启用' : serverAi ? '服务端已配置' : '未启用'}</span>
          <p>使用兼容 OpenAI 的模型解释词句。连通性测试和文章分析可能产生 API 费用。</p>
        </header>
        <form className="form-stack settings-fields" onSubmit={save} autoComplete="off">
          <label>API Base URL<input type="url" maxLength={1000} placeholder="https://api.example.com/v1" value={draft.baseUrl}
            onChange={(e) => { setDraft({ ...draft, baseUrl: e.target.value }); setTest('idle') }} /></label>
          <label>模型名称<input maxLength={200} placeholder="由模型服务商提供" value={draft.model}
            onChange={(e) => { setDraft({ ...draft, model: e.target.value }); setTest('idle') }} /></label>
          <label>API Key<input type="password" autoComplete="new-password" maxLength={512} placeholder="仅在当前页面会话内保存"
            value={draft.apiKey} onChange={(e) => { setDraft({ ...draft, apiKey: e.target.value }); setTest('idle') }} /></label>
          <div className="button-row">
            <button className="button primary" disabled={!complete || test === 'busy'}>启用会话配置</button>
            <button type="button" className="button secondary" disabled={(!complete && !serverAi) || test === 'busy'}
              onClick={() => void testConnection()}><Link2 size={16} />{test === 'busy' ? '正在测试…' : '测试连通性'}</button>
            {config && <button type="button" className="text-button" onClick={() => {
              configure(undefined); setDraft({ baseUrl: '', model: '', apiKey: '' }); setTest('idle'); setError('')
            }}>清除会话配置</button>}
          </div>
          {test === 'success' && <div className="inline-notice" role="status">模型服务已成功返回响应。</div>}
          {error && <p className="error" role="alert">{error}</p>}
          <p className="settings-foot">设置中的密钥随刷新清除。也可从服务端 <code>.env</code> 加载配置。</p>
        </form>
      </section>
      <section className="settings-section">
        <header className="settings-label"><h2>本地学习数据</h2><p>备份文章、进度、生词、复习记录、笔记和偏好。导入时可预览记录数量。</p></header>
        <div className="button-row">
          <button type="button" className="button secondary" disabled={fileBusy} onClick={() => void download()}><ArrowDownToLine size={17} />导出 JSON</button>
          <button type="button" className="button secondary" disabled={fileBusy} onClick={() => fileInput.current?.click()}><ArrowUpFromLine size={17} />导入 JSON</button>
          <input hidden type="file" accept=".json,application/json" ref={fileInput} aria-label="选择备份文件" onChange={async (e) => {
            const input = e.currentTarget
            const file = input.files?.[0]
            if (!file) return
            setFileBusy(true)
            try {
              if (file.size > 60_000_000) throw new Error('备份文件过大。')
              setPending(parseBackup(await file.text()))
            } catch (failure) { notify((failure as Error).message, true) }
            finally { input.value = ''; setFileBusy(false) }
          }} />
        </div>
      </section>
      <section className="settings-section">
        <header className="settings-label"><h2>内容与来源</h2></header>
        <div className="settings-sources">
          <p>示例文章为 LinguaFlow 原创，封面用 OpenAI ImageGen 生成。导入的文章仅保存在当前浏览器，请导入有权使用的内容。</p>
          <p>在线词典由 <a href="https://freedictionaryapi.com/" target="_blank" rel="noreferrer">FreeDictionaryAPI.com</a> 提供，原始释义来自 Wiktionary，适用 <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>。浏览器原生朗读的音色取决于设备。</p>
        </div>
      </section>
    </div>
    {pending && <Modal title="确认恢复学习备份" onClose={() => !fileBusy && setPending(undefined)}>
      <p>将替换此浏览器现有的学习数据和阅读偏好。建议先导出当前数据。</p>
      <dl className="backup-preview">{([
        ['文章记录', pending.articles.length], ['阅读进度', pending.progress.length], ['生词', pending.words.length],
        ...(pending.subscriptions ? [['订阅', pending.subscriptions.length]] : []),
        ['笔记', pending.notes.length], ['学习记录', pending.events.length], ['阅读偏好', pending.preferences.length],
      ] as const).map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
      <div className="modal-actions"><button className="button secondary" disabled={fileBusy} onClick={() => setPending(undefined)}>取消</button>
        <button className="button primary" disabled={fileBusy} onClick={async () => {
          setFileBusy(true)
          try { await restoreBackup(pending); setPending(undefined); notify('学习备份已恢复') }
          catch { notify('恢复失败，原有数据已保留。', true) } finally { setFileBusy(false) }
        }}>确认替换并恢复</button></div>
    </Modal>}
  </main>
}
