import { expect, it, vi } from 'vitest'
import { allowsPublisherDns, isPublicAddress, publisherRequest } from './network.mjs'
import { classicExcerpt, parseFeed, publishers } from './publishers.mjs'
import { extractArticle } from './import.mjs'

const paragraph = 'The night sky above the valley has changed over many years. Researchers compare records from the same patch of sky and consider the season, the shape of the telescope, and the weather at the time.'
const reply = (body, status = 200, headers = {}) => ({ body, status, headers: new Headers(headers) })
const feed = (...items) => '<rss xmlns:dc="urn:dc" xmlns:content="urn:content" xmlns:media="http://search.yahoo.com/mrss/"><channel>' + items.map(({ title, url, body, media = '' }) =>
  '<item><title>' + title + '</title><link>' + url + '</link><dc:creator>Pat Lee</dc:creator>' +
  '<pubDate>Wed, 02 Dec 2026 12:00:00 GMT</pubDate><description>About the sky.</description>' +
  '<content:encoded><![CDATA[' + body + ']]></content:encoded>' + media + '</item>').join('') + '</channel></rss>'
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
  const request = vi.fn(async (url) => new URL(url).pathname !== '/feed/' ? reply('', 403) : reply(feed(valid,
    { ...valid, title: 'Syndicated sky', url: 'https://globalvoices.org/2026/12/02/syndicated/', body: textBody + '<p>Originally published by another outlet.</p>' },
    { ...valid, url: 'https://globalvoices.org.attacker.example/2026/12/02/sky/' })))
  const [article, ...other] = await publishers['global-voices'](request, AbortSignal.timeout(3000))
  expect(request.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/feed/', '/robots.txt'])
  expect(article).toMatchObject({ publisher: 'global-voices', source: 'https://globalvoices.org/2026/12/02/sky/',
    author: 'Pat Lee', published: '2026-12-02', paragraphs: [paragraph, paragraph] })
  expect(article.image).toBeUndefined()
  expect(other).toEqual([])
  expect(() => parseFeed('<!DOCTYPE rss [<!ENTITY expanded "content">]><rss/>')).toThrow()
})

it('takes article photos from multiple publishers without admitting brand art', async () => {
  const image = 'https://www.nasa.gov/wp-content/uploads/2026/12/sky.jpg'
  const nasaStory = { title: 'NASA Looks at the Stars', url: 'https://www.nasa.gov/news-release/stars/',
    body: '<figure><img src="' + image + '" alt="Stars through a telescope"><figcaption>Credit: NASA</figcaption></figure>' + textBody }
  const cdn = 'https://press.example.net/render/photo?w=800&format=avif'
  const articles = await publishers.nasa(async (url) => new URL(url).pathname !== '/feed/' ? reply('', 403) : reply(feed(nasaStory,
    { ...nasaStory, url: 'https://www.nasa.gov/news-release/other/', body: nasaStory.body.replace(image, cdn).replace('Credit: NASA', 'Credit: Pat Lee') },
    { ...nasaStory, url: 'https://www.nasa.gov/news-release/logo/', body: nasaStory.body.replace(image, image.replace('sky.jpg', 'nasa-meatball.jpg')) })),
  AbortSignal.timeout(3000))
  expect(articles.map((item) => item.image)).toEqual([image, cdn, undefined])
  expect(articles[1].imageCredit).toBe('Pat Lee')

  const voaStory = { title: 'A Story About Words', url: 'https://learningenglish.voanews.com/a/a-story/12345.html', body: '',
    media: '<enclosure type="image/webp" url="https://media.example.org/assets/published-story?w=640&amp;quality=80" />' }
  const audio = 'https://voa-audio.voanews.eu/vle/2026/12/01/abc.mp3'
  const request = vi.fn(async (url) => {
    const path = new URL(url).pathname
    if (path.startsWith('/api/')) return reply(feed(voaStory, { ...voaStory, url: 'https://evil.example/a/9876.html' }))
    if (path === '/robots.txt') return reply('User-agent: *\nDisallow:')
    return reply('<article class="wsw">' + textBody + '<p>Pat Lee wrote this story for VOA Learning English.</p><a href="' +
      audio + '">Original audio</a></article>', 200, { 'content-type': 'text/html' })
  })
  expect(await publishers.voa(request, AbortSignal.timeout(3000))).toEqual(expect.arrayContaining([
    expect.objectContaining({ author: 'Pat Lee', audio, paragraphs: expect.arrayContaining([paragraph]),
      image: 'https://media.example.org/assets/published-story?w=640&quality=80' }),
  ]))
  expect(request.mock.calls.every(([url]) => new URL(url).hostname === 'learningenglish.voanews.com')).toBe(true)
})

it('prefers RSS art, then Open Graph and article images, filtering non-editorial media', async () => {
  const link = 'https://globalvoices.org/2026/12/02/sky/'
  const html = '<head><meta property="og:image" content="//brand.example.org/site-logo.jpg">' +
    '<meta property="og:image" content="//cdn.example.org/get?width=800&amp;sig=a%2Fb"></head>' +
    '<article><aside><img src="https://cdn.example.org/spot"></aside><img src="/avatar/photo" width="64" height="64">' +
    '<figure><img data-src="/article-image.jpg?w=720" alt="Night sky with clouds"></figure>' + textBody + '</article>'
  expect(extractArticle(html, link).image).toBe('https://cdn.example.org/get?width=800&sig=a%2Fb')
  const first = { title: 'From RSS', url: link, body: textBody, media:
    '<media:content url="https://cdn.example.org/pixel.gif" type="image/gif" width="1" height="1"/>' +
    '<media:content url="https://cdn.example.net/render?fit=cover&amp;width=640" medium="image"><media:credit>Pat Lee</media:credit></media:content>' }
  const second = { title: 'From page', url: link.replace('/sky/', '/clouds/'), body: textBody }
  const result = await publishers['global-voices'](async (url) => {
    switch (new URL(url).pathname) {
      case '/feed/': return reply(feed(first, second))
      case '/robots.txt': return reply('User-agent: *\nDisallow:')
      default: return reply(html, 200, { 'content-type': 'text/html' })
    }
  }, AbortSignal.timeout(3000))
  expect(result[0]).toMatchObject({ image: 'https://cdn.example.net/render?fit=cover&width=640', imageCredit: 'Pat Lee' })
  expect(result[1].image).toBe('https://cdn.example.org/get?width=800&sig=a%2Fb')
  const noOg = html.replace(/<head>.*?<\/head>/, '')
  expect(extractArticle(noOg, link)).toMatchObject({ image: 'https://globalvoices.org/article-image.jpg?w=720', imageAlt: 'Night sky with clouds' })
})

it('uses the original ebook publication metadata and rejects text posted by permission', () => {
  const book = { id: 11, title: 'An Old Novel', authors: [{ name: 'Writer, Pat' }] }
  const body = 'Release date: June 1, 1998 [eBook #11]\n\n*** START OF THE PROJECT GUTENBERG EBOOK TITLE ***\n\n' +
    'CHAPTER I\n\n' + paragraph + '\n\n' + paragraph + '\n\n*** END OF THE PROJECT GUTENBERG EBOOK TITLE ***'
  expect(classicExcerpt(book, body)).toMatchObject({ author: 'Pat Writer', published: '1998-06-01', excerpt: true, paragraphs: [paragraph, paragraph] })
  expect(classicExcerpt(book, 'This was posted with permission of the copyright holder.\n' + body)).toBeUndefined()
})
