import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import './hover-tooltip.css'

/**
 * Finds the nearest tooltip trigger, including when the pointer is over an icon.
 * @param target
 */
function trigger(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('[data-tooltip]') : null
}

/** Shows a single instant, mouse-only hint above scrollable UI. */
export function HoverTooltip() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const tooltip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    /**
     * Opens the hint under the pointer.
     * @param event
     */
    const enter = (event: MouseEvent) => setAnchor(trigger(event.target))
    /**
     * Closes the hint when leaving its entire trigger.
     * @param event
     */
    const leave = (event: MouseEvent) => {
      if (trigger(event.target) !== trigger(event.relatedTarget)) setAnchor(null)
    }
    /** Clears stale hints when the view moves or a control is activated. */
    const hide = () => setAnchor(null)
    document.addEventListener('mouseover', enter)
    document.addEventListener('mouseout', leave)
    document.addEventListener('pointerdown', hide)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('mouseover', enter)
      document.removeEventListener('mouseout', leave)
      document.removeEventListener('pointerdown', hide)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [])

  useLayoutEffect(() => {
    if (!anchor || !tooltip.current) return
    const rect = anchor.getBoundingClientRect()
    const { offsetWidth, offsetHeight, style } = tooltip.current
    const margin = 4
    const x = rect.left + (rect.width - offsetWidth) / 2
    const above = rect.top - offsetHeight - margin
    const y = above >= margin ? above : rect.bottom + margin
    style.left = `${Math.max(margin, Math.min(x, window.innerWidth - offsetWidth - margin))}px`
    style.top = `${Math.max(margin, Math.min(y, window.innerHeight - offsetHeight - margin))}px`
  }, [anchor])

  return anchor?.dataset.tooltip ? (
    <div class="hover-tooltip" ref={tooltip} aria-hidden="true">
      {anchor.dataset.tooltip}
    </div>
  ) : null
}
