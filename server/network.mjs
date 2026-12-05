import { lookup } from 'node:dns/promises'
import ipaddr from 'ipaddr.js'
import { Agent, fetch } from 'undici'
import publisherInfo from '../shared/publishers.json' with { type: 'json' }

const timeout = 12_000
export const importer = 'LinguaFlow'
const proxyRange = ipaddr.parse('198.18.0.0')
const publisherPaths = new Map()
for (const { routes } of Object.values(publisherInfo)) {
  for (const [host, pattern] of Object.entries(routes)) {
    const rules = publisherPaths.get(host) ?? []
    rules.push(new RegExp(pattern, 'i'))
    publisherPaths.set(host, rules)
  }
}

export function parsePublicUrl(input) {
  let url
  try { url = new URL(input) } catch { throw new Error('请输入完整的 HTTP(S) 网址。') }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      /^(localhost|localhost\.localdomain)$/i.test(hostname) ||
      (!ipaddr.isValid(hostname) && (!hostname.includes('.') || /\.(local|internal|localhost|test|invalid|onion|home|lan)$/i.test(hostname)))) {
    throw new Error('仅支持使用标准端口的公开 HTTP(S) 网址。')
  }
  if (ipaddr.isValid(hostname) && !isPublicAddress(hostname)) throw new Error('该地址不属于公网。')
  url.hash = ''
  return url
}

export function isPublicAddress(address) {
  if (!ipaddr.isValid(address)) return false
  const parsed = ipaddr.parse(address)
  if (parsed.kind() === 'ipv6') {
    return parsed.range() === 'unicast' && parsed.match(ipaddr.parse('2000::'), 3)
  }
  return parsed.range() === 'unicast' && !parsed.match(ipaddr.parse('192.0.0.0'), 24)
}

export async function readLimited(response, limit) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new Error('响应内容超出大小限制。')
  }
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let output = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new Error('响应内容超出大小限制。')
      output += decoder.decode(value, { stream: true })
    }
    return output + decoder.decode()
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export function allowsPublisherDns(addresses) {
  return addresses.length > 0 && (addresses.every(({ address }) => isPublicAddress(address)) ||
    addresses.every(({ address }) => ipaddr.IPv4.isValid(address) && ipaddr.IPv4.parse(address).match(proxyRange, 15)))
}

function dispatcherFor(allowsAddresses) {
  return new Agent({
    connect: {
      rejectUnauthorized: true,
      lookup(hostname, options, callback) {
        lookup(hostname, { all: true, verbatim: true }).then((addresses) => {
          if (!allowsAddresses(addresses)) {
            callback(Object.assign(new Error('域名解析到非公网地址。'), { code: 'ERR_NON_PUBLIC_ADDRESS' }))
            return
          }
          if (options.all) callback(null, addresses)
          else callback(null, addresses[0].address, addresses[0].family)
        }, callback)
      },
    },
  })
}

const publisherDispatcher = dispatcherFor(allowsPublisherDns)

async function fetchLimited(url, dispatcher, { accept, limit, signal = AbortSignal.timeout(timeout), ...init }) {
  try {
    const response = await fetch(url, {
      ...init, dispatcher, signal, redirect: 'manual',
      headers: { accept, 'user-agent': importer + '/1.0', ...init.headers },
    })
    if (!response.ok) {
      await response.body?.cancel()
      return { status: response.status, headers: response.headers, body: '' }
    }
    return { status: response.status, headers: response.headers, body: await readLimited(response, limit) }
  } catch (error) {
    if (error.cause?.code === 'ERR_NON_PUBLIC_ADDRESS') throw new Error('域名解析到非公网地址，已阻止访问。', { cause: error.cause })
    throw error
  }
}

export async function publicRequest(input, options) {
  const url = parsePublicUrl(input)
  const dispatcher = dispatcherFor((addresses) => addresses.length > 0 && addresses.every(({ address }) => isPublicAddress(address)))
  try { return await fetchLimited(url, dispatcher, options) }
  finally { await dispatcher.destroy() }
}

function isPublisherUrl(url) {
  return url.protocol === 'https:' && publisherPaths.get(url.hostname)?.some((rule) => rule.test(url.pathname + url.search))
}

export async function publisherRequest(input, { accept, limit, signal }) {
  const url = parsePublicUrl(input)
  if (!isPublisherUrl(url)) {
    throw new Error('Unexpected publisher URL', { cause: { code: 'ERR_PUBLISHER_URL' } })
  }
  // Only these fixed HTTPS publishers may use a local proxy's synthetic DNS records.
  // Certificate verification and manual redirects still apply; user-supplied URLs use publicRequest.
  return fetchLimited(url, publisherDispatcher, { accept, limit, signal })
}

export function readingSourceRequest(input, options) {
  const url = parsePublicUrl(input)
  return isPublisherUrl(url) ? publisherRequest(url, options) : publicRequest(url, options)
}
