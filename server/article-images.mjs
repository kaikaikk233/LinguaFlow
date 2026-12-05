import { parsePublicUrl } from './network.mjs'

const unrelated = /(?:^|[^\p{L}\d])(?:logos?|logotype|logomark|insignia|meatball|favicon|avatars?|gravatar|author[-_ ]?(?:photo|image|avatar)|profile[-_ ]?(?:photo|image|picture)|nasa[-_ ]?(?:worm|emblem)|site[-_ ]?(?:icon|banner)|share[-_ ]?card|placeholders?|spacer|tracking|trackers?|pixel|beacon|ads?|advertisements?|sponsored)(?=$|[^\p{L}\d])/iu
const excludedContext = 'aside, footer, nav, header[role="banner"], [hidden], [aria-hidden="true"], [data-ad], [data-ad-slot], [data-noembed], [data-nosnippet], .advertisement, .ad, .author-bio, .related-posts'
const mediaNamespace = 'http://search.yahoo.com/mrss'
const isMedia = (node, names) => node.namespaceURI?.replace(/\/$/, '') === mediaNamespace && names.includes(node.localName)
const clean = (value) => (value ?? '').replace(/\s+/g, ' ').trim()
const text = (node) => clean(node?.textContent)
const preferredImages = 'img.wp-post-image, img.featured-image, .featured-image img, .article-hero img, .hds-media img'
const bodyImages = 'article img, main figure img, .wsw img'

function imageKey(raw, base) {
  try {
    const url = new URL(raw, base)
    return url.hostname + url.pathname.replace(/-\d+x\d+(?=\.[^.]+$)/i, '')
  } catch { return undefined }
}

function decoded(value) {
  try { return decodeURIComponent(value) } catch { return value }
}

export function chooseArticleImage(candidates, base) {
  const withKeys = candidates.map((candidate) => ({ ...candidate, key: candidate.url && imageKey(candidate.url, base) }))
  const blocked = new Set(withKeys.filter(({ restricted }) => restricted).map(({ key }) => key))
  for (const { url: raw, type, width, height, alt, credit, context, key } of withKeys) {
    if (!raw || blocked.has(key) || (type && !/^image\//i.test(type))) continue
    if ((+width > 0 && +width < 160) || (+height > 0 && +height < 90)) continue
    try {
      const url = parsePublicUrl(new URL(raw, base))
      // Images are loaded by the browser. Stick to public HTTPS URLs, even when a legacy feed uses HTTP.
      url.protocol = 'https:'
      const path = decoded(url.pathname)
      const signals = [url.hostname, path, decoded(url.search), alt, context].join(' ')
      if (url.href.length > 2048 || unrelated.test(signals) || /\.(?:svg|ico|mp[34]|m4[av]|webm|pdf)$/i.test(path) ||
          /^\/(?:cache\/epub\/\d+\/)?pg\d+\.cover\./i.test(path)) continue
      const queryDimensions = [
        ['width', 'w', 160],
        ['height', 'h', 90],
      ]
      if (queryDimensions.some(([property, abbreviation, min]) => {
        const size = Number(url.searchParams.get(property) || url.searchParams.get(abbreviation))
        return size > 0 && size < min
      })) continue
      const related = withKeys.filter((candidate) => candidate.key === key)
      return { image: url.href, imageAlt: clean(alt || related.find((candidate) => candidate.alt)?.alt).slice(0, 300) || undefined,
        imageCredit: clean(credit || related.find((candidate) => candidate.credit)?.credit).slice(0, 300) || undefined }
    } catch { /* Skip malformed and non-public URLs. */ }
  }
  return {}
}

export function feedImages(item) {
  const nodes = [...item.getElementsByTagName('*')]
  const result = []
  // Prefer an enclosure or full-size Media RSS image to a thumbnail.
  for (const names of [['enclosure', 'content'], ['thumbnail', 'image']]) {
    for (const node of nodes) {
      if (!names.includes(node.localName)) continue
      const media = isMedia(node, names)
      if (!media && (node.namespaceURI || !['enclosure', 'image'].includes(node.localName) || node.parentElement !== item)) continue
      const type = node.getAttribute('type')
      const medium = node.getAttribute('medium')
      if (medium && medium !== 'image') continue
      if (node.localName === 'enclosure' && !/^image\//i.test(type ?? '')) continue
      // A video thumbnail is still an article image only when the feed describes it as an image in its own right.
      if (node.localName === 'thumbnail' && ['video', 'audio'].includes(node.parentElement?.getAttribute('medium'))) continue
      const metadata = [...node.children, ...node.parentElement.children]
      const find = (name) => metadata.find((child) => isMedia(child, [name]))
      const restricted = metadata.some((child) => isMedia(child, ['restriction']) &&
        child.getAttribute('type') === 'sharing' && child.getAttribute('relationship') === 'deny')
      result.push({ url: node.getAttribute('url') ?? text([...node.children].find((child) => child.localName === 'url')),
        type, width: node.getAttribute('width'), height: node.getAttribute('height'), restricted,
        alt: text(find('title')), credit: text(find('credit')) })
    }
  }
  return result
}

function openGraphImages(document) {
  const images = []
  let current
  for (const node of document.querySelectorAll('meta[property^="og:image"]')) {
    const field = node.getAttribute('property').slice('og:image'.length)
    const value = node.getAttribute('content')
    if (!field || field === ':url') {
      if (value && current?.url !== value) {
        current = { url: value }
        images.push(current)
      }
    } else if (field === ':secure_url') {
      if (!current) { current = {}; images.push(current) }
      if (value) current.url = value
    } else if (current && [':width', ':height', ':alt', ':type'].includes(field)) {
      current[field.slice(1)] = value
    }
  }
  return images
}

function imageCandidate(node) {
  const figure = node.closest('figure, .wp-caption, .hds-media, .img-wrap')
  const context = [node.className, node.id, figure?.className, figure?.id, node.parentElement?.className].filter(Boolean).join(' ')
  const url = node.getAttribute('data-src') || node.getAttribute('data-lazy-src') || node.getAttribute('src')
  const srcSet = node.getAttribute('data-srcset') || node.getAttribute('srcset') || node.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset')
  // Keep comma-containing CDN parameters intact by reading the first URL token.
  const responsive = srcSet?.trim().match(/^\S+/)?.[0]?.replace(/,$/, '')
  const caption = text(figure?.querySelector('figcaption, .wp-caption-text, .caption'))
  const credit = text(figure?.querySelector('[class*="credit"], [class*="Credit"], [rel="author"]')) ||
    clean(caption.match(/(?:photo(?:graph)?|image)?\s*credit\s*:\s*(.+)/i)?.[1]) ||
    (/\b(?:by|courtesy of|photo|image|CC BY|public domain)\b/i.test(caption) ? caption : '')
  return { url: url && !url.startsWith('data:') ? url : responsive, width: node.getAttribute('width'),
    height: node.getAttribute('height'), alt: node.getAttribute('alt'), context, credit,
    restricted: /\b(?:all rights reserved|do not reproduce|not for (?:republication|redistribution))\b/i.test(caption) }
}

export function documentImages(document) {
  const candidates = [...new Set([...document.querySelectorAll(preferredImages), ...document.querySelectorAll(bodyImages)])]
    .filter((node) => !node.closest(excludedContext)).slice(0, 32).map(imageCandidate)
  return [...openGraphImages(document), ...candidates]
}
