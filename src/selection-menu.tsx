import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'

export function SelectionMenu({ range, toolbar, children }: {
  range: Range; toolbar: RefObject<HTMLDivElement | null>; children: ReactNode
}) {
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = menu.current
    if (!element) return
    const viewport = window.visualViewport
    const touch = window.matchMedia('(pointer: coarse)')
    let frame = 0

    function place() {
      if (!element) return
      const margin = 12
      const viewportLeft = viewport?.offsetLeft ?? 0
      const viewportTop = viewport?.offsetTop ?? 0
      const usableWidth = viewport?.width ?? document.documentElement.clientWidth
      const left = viewportLeft + margin
      const right = viewportLeft + usableWidth - margin
      const top = Math.max(viewportTop, toolbar.current?.getBoundingClientRect().bottom ?? 0) + margin
      const bottom = viewportTop + (viewport?.height ?? window.innerHeight) - margin
      const rect = range.getBoundingClientRect()
      const visible = !range.collapsed && rect.bottom > top - margin && rect.top < bottom &&
        rect.right > left && rect.left < right
      if (!visible) {
        element.style.visibility = 'hidden'
        return
      }

      element.style.maxWidth = Math.max(0, right - left) + 'px'
      const { offsetWidth: width, offsetHeight: height } = element
      if (height > bottom - top) {
        element.style.visibility = 'hidden'
        return
      }
      const gap = touch.matches ? 22 : 10
      const above = rect.top - gap - height
      const below = rect.bottom + gap
      const fitsAbove = above >= top
      const fitsBelow = below + height <= bottom
      const preferBelow = touch.matches || !fitsAbove
      const y = fitsBelow && preferBelow ? below : fitsAbove ? above :
        rect.top - top > bottom - rect.bottom ? top : bottom - height
      const center = (Math.max(left, rect.left) + Math.min(right, rect.right)) / 2
      const x = Math.max(left, Math.min(right - width, center - width / 2))
      element.style.left = x + 'px'
      element.style.top = y + 'px'
      element.style.visibility = 'visible'
    }

    const schedule = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(place)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(element)
    if (toolbar.current) observer.observe(toolbar.current)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    viewport?.addEventListener('resize', schedule)
    viewport?.addEventListener('scroll', schedule)
    place()
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      viewport?.removeEventListener('resize', schedule)
      viewport?.removeEventListener('scroll', schedule)
    }
  }, [range, toolbar])

  return <div className="selection-menu" ref={menu} role="group" aria-label="划词工具" onPointerDown={(event) => {
    if (event.target instanceof Element && event.target.closest('button')) event.preventDefault()
  }}>{children}</div>
}
