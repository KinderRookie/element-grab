// Stands in for Orca's browser-page-viewport: Orca's preset-size viewports scroll inside a host
// scroller. The extension's page is the tab's own window, which the viewport bridge watches.
export function subscribeBrowserPageViewportScroll(
  scroller: HTMLElement | null,
  onScroll: () => void
): () => void {
  if (!scroller) {
    return () => {}
  }
  scroller.addEventListener('scroll', onScroll, { passive: true })
  return () => scroller.removeEventListener('scroll', onScroll)
}
