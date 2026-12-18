// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/viewport/use-browser-page-annotation-viewport-tracking.ts.
import { useEffect, type Dispatch, type SetStateAction } from 'react'
import type { BrowserOverlayViewport } from './browser-annotation-geometry'
import { subscribeBrowserPageViewportScroll } from './browser-page-viewport'

export function useBrowserPageAnnotationViewportTracking({
  isActive,
  pendingAnnotation,
  annotationCount,
  container,
  scroller,
  setBrowserOverlayViewport
}: {
  isActive: boolean
  pendingAnnotation: unknown
  annotationCount: number
  container: HTMLDivElement | null
  scroller: HTMLDivElement | null
  setBrowserOverlayViewport: Dispatch<SetStateAction<BrowserOverlayViewport>>
}): void {
  useEffect(() => {
    if (!isActive || (!pendingAnnotation && annotationCount === 0)) {
      return
    }
    let frame: number | null = null
    const bump = (): void => {
      if (frame !== null) {
        return
      }
      frame = window.requestAnimationFrame(() => {
        frame = null
        setBrowserOverlayViewport((current) => ({ ...current, version: current.version + 1 }))
      })
    }
    const observer =
      typeof ResizeObserver === 'undefined' || !container ? null : new ResizeObserver(bump)
    if (observer && container) {
      observer.observe(container)
    }
    const unsubscribe = subscribeBrowserPageViewportScroll(scroller, bump)
    return () => {
      observer?.disconnect()
      unsubscribe()
      if (frame !== null) {
        window.cancelAnimationFrame(frame)
      }
    }
  }, [annotationCount, container, isActive, pendingAnnotation, scroller, setBrowserOverlayViewport])
}
