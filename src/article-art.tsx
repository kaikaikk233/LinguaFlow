import { useState, type SyntheticEvent } from 'react'
import { Link } from 'react-router'
import type { Article } from './data'
import { articleImageUrl } from './external-content'

export function ArticleArt({ article, className, to, lazy = false }: {
  article: Article; className: string; to?: string; lazy?: boolean
}) {
  const src = articleImageUrl(article)
  const [loaded, setLoaded] = useState<string>()
  const [failed, setFailed] = useState<string>()
  if (!src || failed === src) return null
  const ready = loaded === src
  const attributes = { className: 'article-art ' + className, 'data-ready': ready, 'aria-hidden': ready ? undefined : true }

  function loadedImage(event: SyntheticEvent<HTMLImageElement>) {
    const { naturalWidth, naturalHeight } = event.currentTarget
    if (naturalWidth < 160 || naturalHeight < 90 || naturalWidth > 6 * naturalHeight || naturalHeight > 4 * naturalWidth) {
      setFailed(src)
    } else setLoaded(src)
  }

  const image = <img key={src} className="cover" src={src} loading={lazy ? 'lazy' : 'eager'}
    alt={to ? '' : article.imageAlt ?? ''} decoding="async" referrerPolicy="no-referrer"
    onLoad={loadedImage} onError={() => setFailed(src)} />

  return to ? <Link {...attributes} to={to} tabIndex={-1} aria-label={'阅读 ' + article.title + '（封面）'}>{image}</Link>
    : <figure {...attributes}>{image}
      {article.imageCredit && <figcaption>图片 · {article.imageCredit}</figcaption>}
    </figure>
}
