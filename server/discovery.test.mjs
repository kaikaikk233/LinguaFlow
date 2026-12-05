import { expect, it, vi } from 'vitest'
import { createApi } from './api.mjs'
import { createDiscovery } from './discovery.mjs'
import { allowsPublisherDns, isPublicAddress, publisherRequest } from './network.mjs'
import { classicExcerpt, parseFeed, publishers } from './publishers.mjs'

const paragraph = 'The night sky above the valley has changed over many years. Researchers compare records from the same patch of sky and consider the season, the shape of the telescope, and the weather at the time.'
const reply = (body, status = 200, headers = {}) => ({ body, status, headers: new Headers(headers) })
const feed = (...items) => '<rss xmlns:dc="urn:dc" xmlns:content="urn:content"><channel>' + items.map(({ title, url, body }) =>
  '<item><title>' + title + '</title><link>' + url + '</link><dc:creator>Pat Lee</dc:creator>' +
  '<pubDate>Wed, 02 Dec 2026 12:00:00 GMT</pubDate><description>About the sky.</description>' +
  '<content:encoded><![CDATA[' + body + ']]></content:encoded></item>').join('') + '</channel></rss>'
const textBody = '<p>' + paragraph + '</p><p>' + paragraph + '</p>'

it('allows synthetic DNS only for the fixed HTTPS publisher transport', async () => {
  expect(isPublicAddress('198.18.0.1')).toBe(false)
  expect(allowsPublisherDns([{ address: '198.18.0.1' }, { address: '198.19.10.1' }])).toBe(true)
  expect(allowsPublisherDns([{ address: '1.1.1.1' }])).toBe(true)
  for (const address of ['127.0.0.1', '192.168.0.2', '169.254.1.1', '::1', '::ffff:198.18.0.1']) {
    expect(allowsPublisherDns([{ address }])).toBe(false)
    expect(allowsPublisherDns([{ address }, { address: '198.18.0.1' }])).toBe(false)
  }
  for (const url of [
    'http://www.nasa.gov/feed/', 'https://www.nasa.gov.example/feed/', 'https://www.nasa.gov/other/',
    'https://www.nasa.gov/feed/?different=1', 'https://mirror.cs.odu.edu/gutenberg-epub/11/pg12.txt',
  ]) {
    await expect(publisherRequest(url, { accept: 'text/plain', limit: 200 })).rejects.toThrow('Unexpected publisher URL')
  }
})

it('normalizes licensed RSS articles, rejects unsafe URLs and explicitly syndicated text', async () => {
  const valid = { title: 'The Evening Sky', url: 'https://globalvoices.org/2026/12/02/sky/?utm_source=rss',
    body: textBody + '<figure><img src="http://127.0.0.1/private"><figcaption>External photo credit.</figcaption></figure><script>bad()</script>' }
  const request = vi.fn(async () => reply(feed(valid,
    { ...valid, title: 'Syndicated sky', url: 'https://globalvoices.org/2026/12/02/syndicated/', body: textBody + '<p>Originally published by another outlet.</p>' },
    { ...valid, url: 'https://globalvoices.org.attacker.example/2026/12/02/sky/' })))
  const [article, ...other] = await publishers['global-voices'](request, AbortSignal.timeout(3000))
  expect(request).toHaveBeenCalledTimes(1)
  expect(article).toMatchObject({ publisher: 'global-voices', source: 'https://globalvoices.org/2026/12/02/sky/',
    author: 'Pat Lee', published: '2026-12-02', paragraphs: [paragraph, paragraph] })
  expect(article.image).toBeUndefined()
  expect(other).toEqual([])
  expect(() => parseFeed('<!DOCTYPE rss [<!ENTITY expanded "content">]><rss/>')).toThrow()
})

it('uses only NASA-credited images and VOA credit-verified audio', async () => {
  const image = 'https://www.nasa.gov/wp-content/uploads/2026/12/sky.jpg'
  const nasaStory = { title: 'NASA Looks at the Stars', url: 'https://www.nasa.gov/news-release/stars/',
    body: '<figure><img src="' + image + '" alt="Stars through a telescope"><figcaption>Credit: NASA</figcaption></figure>' + textBody }
  const articles = await publishers.nasa(async () => reply(feed(nasaStory,
    { ...nasaStory, url: 'https://www.nasa.gov/news-release/other/', body: nasaStory.body.replace('Credit: NASA', 'Credit: Outside Agency') },
    { ...nasaStory, url: 'https://www.nasa.gov/news-release/logo/', body: nasaStory.body.replace(image, image.replace('sky.jpg', 'nasa-meatball.jpg')) })),
  AbortSignal.timeout(3000))
  expect(articles.map((item) => item.image)).toEqual([image, undefined, undefined])

  const voaStory = { title: 'A Story About Words', url: 'https://learningenglish.voanews.com/a/a-story/12345.html', body: '' }
  const audio = 'https://voa-audio.voanews.eu/vle/2026/12/01/abc.mp3'
  const request = vi.fn(async (url) => {
    const path = new URL(url).pathname
    if (path.startsWith('/api/')) return reply(feed(voaStory, { ...voaStory, url: 'https://evil.example/a/9876.html' }))
    if (path === '/robots.txt') return reply('User-agent: *\nDisallow:')
    return reply('<article class="wsw">' + textBody + '<p>Pat Lee wrote this story for VOA Learning English.</p><a href="' +
      audio + '">Original audio</a></article>', 200, { 'content-type': 'text/html' })
  })
  expect(await publishers.voa(request, AbortSignal.timeout(3000))).toEqual(expect.arrayContaining([
    expect.objectContaining({ author: 'Pat Lee', audio, paragraphs: expect.arrayContaining([paragraph]) }),
  ]))
  expect(request.mock.calls.every(([url]) => new URL(url).hostname === 'learningenglish.voanews.com')).toBe(true)
})

it('uses the original ebook publication metadata and rejects text posted by permission', () => {
  const book = { id: 11, title: 'An Old Novel', authors: [{ name: 'Writer, Pat' }] }
  const body = 'Release date: June 1, 1998 [eBook #11]\n\n*** START OF THE PROJECT GUTENBERG EBOOK TITLE ***\n\n' +
    'CHAPTER I\n\n' + paragraph + '\n\n' + paragraph + '\n\n*** END OF THE PROJECT GUTENBERG EBOOK TITLE ***'
  expect(classicExcerpt(book, body)).toMatchObject({ author: 'Pat Writer', published: '1998-06-01', excerpt: true, paragraphs: [paragraph, paragraph] })
  expect(classicExcerpt(book, 'This was posted with permission of the copyright holder.\n' + body)).toBeUndefined()
})

it('coalesces concurrent requests, deduplicates and serves cached sources after failure', async () => {
  let now = 100_000
  const first = { id: 'x', title: 'The Evening Sky' }
  const nasa = vi.fn().mockResolvedValueOnce([first, first, { id: 'y', title: 'The Evening Sky!' }])
    .mockRejectedValueOnce(new Error('Disconnected')).mockResolvedValueOnce([{ id: 'z', title: 'The Morning Sky' }])
  const voa = vi.fn().mockRejectedValue(new Error('Feed unreachable'))
  const api = createApi({ discovery: createDiscovery({ adapters: { nasa, voa }, clock: () => now }) })
  const get = async () => (await api.request('/api/discover')).json()
  const [initial, other] = await Promise.all([get(), get()])
  expect(initial).toEqual(other)
  expect(initial.sources).toEqual([
    { publisher: 'nasa', status: 'ready', articles: [first], synced: now },
    { publisher: 'voa', status: 'unavailable', articles: [], synced: 0 },
  ])
  expect(nasa).toHaveBeenCalledTimes(1)
  await api.request('/api/discover/refresh', { method: 'POST' })
  expect(nasa).toHaveBeenCalledTimes(1)
  now += 61_000
  await api.request('/api/discover/refresh', { method: 'POST' })
  expect((await get()).sources[0]).toMatchObject({ status: 'stale', articles: [first] })
  now += 16 * 60_000
  expect((await get()).sources[0]).toMatchObject({ status: 'ready', articles: [{ id: 'z' }] })
})
