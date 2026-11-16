import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApi } from './api.mjs'
import { extractArticle, importArticle } from './import.mjs'
import { isPublicAddress, parsePublicUrl, readLimited } from './network.mjs'

const paragraph = 'The city library was built from pale stone, and its windows collected the morning light. Nearby, a short path led between two rows of trees towards a pond with several small wooden benches.'
const articleHtml = '<html><head><title>Library at Dawn</title><meta property="article:published_time" content="2026-01-01"></head><body><article><p>' +
  paragraph + '</p><p>' + paragraph + '</p><script>throw new Error("No scripts")</script></article></body></html>'
const response = (status, body = '', headers = {}) => ({ status, body, headers: new Headers(headers) })
const jsonPost = (body, headers = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } })
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('公开网址导入', () => {
  it('拒绝受限、非标准端口和非 HTTP 地址', () => {
    for (const value of ['http://localhost/', 'http://127.0.0.1/', 'http://[::1]/', 'file:///x', 'http://10.0.0.1/', 'https://example.com:8080/']) {
      expect(() => parsePublicUrl(value)).toThrow()
    }
    expect(isPublicAddress('8.8.8.8')).toBe(true)
    expect(isPublicAddress('::ffff:10.1.1.1')).toBe(false)
    expect(isPublicAddress('fd00::42')).toBe(false)
  })

  it('尊重 robots.txt 和付费访问标记', async () => {
    const block = vi.fn(async () => response(200, 'User-agent: *\nDisallow: /private'))
    await expect(importArticle('https://example.com/private', block)).rejects.toThrow('robots.txt')
    expect(block).toHaveBeenCalledTimes(1)
    const paywall = '<script type="application/ld+json">{"isAccessibleForFree":false}</script>'
    expect(() => extractArticle(articleHtml.replace('</head>', paywall + '</head>'), 'https://example.com/')).toThrow('订阅')
  })

  it('逐跳验证并提取纯文本与来源', async () => {
    const request = vi.fn().mockResolvedValueOnce(response(404)).mockResolvedValueOnce(response(302, '', { location: 'https://example.org/article' }))
      .mockResolvedValueOnce(response(404)).mockResolvedValueOnce(response(200, articleHtml, { 'content-type': 'text/html; charset=utf-8' }))
    const result = await importArticle('https://example.com/start', request)
    expect(request).toHaveBeenCalledTimes(4)
    expect(result).toMatchObject({ title: 'Library at Dawn', source: 'https://example.org/article', paragraphs: [paragraph, paragraph] })
    const unsafe = vi.fn().mockResolvedValueOnce(response(404)).mockResolvedValueOnce(response(302, '', { location: 'http://127.0.0.1/' }))
    await expect(importArticle('https://example.com/start', unsafe)).rejects.toThrow('公网')
    await expect(readLimited(new Response('test string'), 4)).rejects.toThrow('大小限制')
  })
})

describe('词典和可选 AI', () => {
  it('解析词性、音标、语义对应的中文和来源', async () => {
    const api = createApi({ dictionaryRequest: async () => response(200, JSON.stringify({ word: 'refuge',
      entries: [{ partOfSpeech: 'noun', pronunciations: [{ type: 'ipa', text: '/ref/' }], senses: [{ definition: 'Shelter',
        translations: [{ language: { code: 'cmn' }, word: '庇护' }, { language: { code: 'es' }, word: 'refugio' }] }] }],
    })) })
    const result = await api.request('/api/dictionary/refuge')
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ word: 'refuge', ipa: '/ref/', definitions: [{ pos: 'noun', definition: 'Shelter',
      translations: ['庇护'] }], source: 'https://en.wiktionary.org/wiki/refuge#English' })
  })

  it('无密钥时拒绝 AI 请求，且拦截跨站调用', async () => {
    vi.stubEnv('AI_API_KEY', '')
    const aiRequest = vi.fn()
    const api = createApi({ aiRequest })
    expect(await (await api.request('/api/status')).json()).toEqual({ ai: false })
    expect((await api.request('/api/ai', jsonPost({ mode: 'test' }))).status).toBe(400)
    expect((await api.request('/api/ai', jsonPost({ mode: 'test' }, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
    expect(aiRequest).not.toHaveBeenCalled()
  })

  it('在兼容模型响应中校验结构化 JSON 并处理额度错误', async () => {
    vi.stubEnv('AI_API_KEY', 'mock-key')
    vi.stubEnv('AI_BASE_URL', 'https://example.org/v1')
    vi.stubEnv('AI_MODEL', 'mock-model')
    const modelResponse = { translation: '中文', structure: '主干', clauses: ['修饰'], phrases: ['短语'] }
    const send = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(modelResponse) } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'unstructured' } }] })))
      .mockResolvedValueOnce(new Response('', { status: 429 }))
    vi.stubGlobal('fetch', send)
    const api = createApi()
    const input = jsonPost({ mode: 'sentence', selection: 'The library was built from stone.' })
    expect(await (await api.request('/api/ai', input)).json()).toEqual(modelResponse)
    const [url, request] = send.mock.calls[0]
    expect(url.pathname).toBe('/v1/chat/completions')
    expect(JSON.parse(request.body).messages[1].content).toContain('The library was built from stone.')
    expect((await (await api.request('/api/ai', input)).json()).error).toContain('结构化')
    expect((await (await api.request('/api/ai', input)).json()).error).toContain('额度')
  })
})
