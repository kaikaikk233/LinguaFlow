import { useCallback, useEffect, useRef, useState } from 'react'
import { db, type Dictionary, type Preferences } from './data'
import { offlineDictionary } from './examples'
import { request } from './ui'

export type Selection = {
  quote: string; sentence: string; nearby: string; paragraph: number; lastParagraph: number
  start: number; end: number; left: number; top: number; below: boolean
}

export function readSelection(article: HTMLElement, paragraphs: string[]): Selection | undefined {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const quote = selection.toString().trim()
  if (!quote || quote.length > 4000 || !/[a-z]/i.test(quote) ||
      !article.contains(range.startContainer) || !article.contains(range.endContainer)) return
  const point = (node: Node, offset: number) => {
    const element = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('p[data-paragraph]')
    if (!element) return
    const leading = document.createRange()
    leading.selectNodeContents(element)
    leading.setEnd(node, offset)
    return { paragraph: Number(element.dataset.paragraph), offset: leading.toString().length }
  }
  const start = point(range.startContainer, range.startOffset)
  const end = point(range.endContainer, range.endOffset)
  if (!start || !end) return
  const paragraph = paragraphs[start.paragraph]
  const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(paragraph)]
  const sentenceIndex = sentences.findIndex(({ index, segment }) => start.offset < index + segment.length)
  const sentence = (start.paragraph === end.paragraph && sentenceIndex >= 0
    ? sentences.slice(sentenceIndex).filter(({ index }) => index < end.offset).map(({ segment }) => segment).join('').trim() || quote
    : quote).slice(0, 4000)
  const previous = sentences[sentenceIndex - 1]?.segment ?? paragraphs[start.paragraph - 1] ?? ''
  const next = sentences.find(({ index }) => index >= end.offset && index > start.offset)?.segment ?? paragraphs[end.paragraph + 1] ?? ''
  const rect = range.getBoundingClientRect()
  const below = rect.top < 183 || (window.innerWidth < 650 && rect.bottom < window.innerHeight * 0.55)
  return { quote, sentence, nearby: previous.slice(-1150) + '\n' + next.slice(0, 1150),
    paragraph: start.paragraph, lastParagraph: end.paragraph, start: start.offset, end: end.offset,
    left: rect.left + rect.width / 2, top: below ? rect.bottom + 12 : rect.top - 12, below }
}

export async function lookupDictionary(word: string, refresh: boolean, signal: AbortSignal) {
  const cached = await db.dictionary.get(word).catch(() => undefined)
  const fallback = offlineDictionary.get(word)
  if (!refresh && cached && Date.now() - cached.cachedAt < 30 * 86400000) return { entry: cached }
  try {
    const entry = await request<Dictionary>('/api/dictionary/' + encodeURIComponent(word), undefined, signal)
    await db.dictionary.put({ ...entry, word, cachedAt: Date.now() }).catch(() => {})
    return { entry }
  } catch (error) {
    if (signal.aborted) throw error
    return { entry: cached ?? fallback, warning: (error as Error).message }
  }
}

export function useSpeech(preferences: Preferences) {
  const speech = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [error, setError] = useState('')
  const [kind, setKind] = useState<'article' | 'selection'>('article')
  const settings = useRef(preferences)
  settings.current = preferences
  const queue = useRef<string[]>([])
  const index = useRef(0)
  const generation = useRef(0)
  const restartOnResume = useRef(false)
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)

  const stop = useCallback(() => {
    generation.current++
    restartOnResume.current = false
    queue.current = []
    speech?.cancel()
    utterance.current = null
    setState('idle')
  }, [speech])

  useEffect(() => {
    if (!speech) return
    const update = () => setVoices(speech.getVoices().filter((voice) => /^en(?:-|$)/i.test(voice.lang)))
    update()
    speech.addEventListener('voiceschanged', update)
    return () => {
      speech.removeEventListener('voiceschanged', update)
      generation.current++
      speech.cancel()
    }
  }, [speech])

  function speakNext(revision: number) {
    if (revision !== generation.current || !speech) return
    const text = queue.current[index.current]
    if (!text) { stop(); return }
    const line = new SpeechSynthesisUtterance(text)
    utterance.current = line
    line.lang = 'en-US'
    line.rate = settings.current.speed
    const voice = speech.getVoices().find((option) => option.voiceURI === settings.current.voice)
    if (voice) { line.voice = voice; line.lang = voice.lang }
    line.onend = () => { if (revision === generation.current) { index.current++; speakNext(revision) } }
    line.onerror = () => { if (revision === generation.current) { stop(); setError('设备无法朗读。请尝试切换英文声音或检查系统语音。') } }
    speech.speak(line)
  }

  function start(inputs: string[], mode: 'article' | 'selection') {
    if (!speech) return
    stop()
    setError('')
    setKind(mode)
    queue.current = inputs.flatMap((value) =>
      [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(value)]
        .flatMap(({ segment }) => segment.trim().match(/.{1,220}(?:\s|$)|\S{1,220}/gu) ?? []))
    index.current = 0
    if (queue.current.length) { speech.resume(); setState('playing'); speakNext(generation.current) }
  }

  function toggle() {
    if (!speech || state === 'idle') return
    if (state === 'playing') { speech.pause(); setState('paused'); return }
    if (restartOnResume.current) {
      restartOnResume.current = false
      const revision = ++generation.current
      speech.cancel()
      speech.resume()
      speakNext(revision)
    } else speech.resume()
    setState('playing')
  }

  function applySettings(updates: Partial<Preferences>) {
    settings.current = { ...settings.current, ...updates }
    if (state === 'paused') restartOnResume.current = true
    if (!speech || state !== 'playing') return
    const revision = ++generation.current
    speech.cancel()
    speakNext(revision)
  }

  return { supported: Boolean(speech), voices, state, kind, error, start, stop, toggle, applySettings }
}
