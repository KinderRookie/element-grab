// Tracks the extension's own shadow hosts so the picker never targets them and screenshots
// never include them (Orca hides its overlays the same way before capturePage()).
const hosts = new Set<HTMLElement>()
let uiHost: HTMLElement | null = null

/** The palette/overlay host; the picker host is slotted just before it in tree order. */
export function setUiHost(host: HTMLElement | null): void {
  uiHost = host
}

export function getUiHost(): HTMLElement | null {
  return uiHost
}

export function registerOwnHost(host: HTMLElement): () => void {
  hosts.add(host)
  return () => hosts.delete(host)
}

/** The annotation viewport bridge's badge host (viewport-bridge-core.js), also our own UI. */
export const ANNOTATION_OVERLAY_HOST_SELECTOR = '[data-orca-browser-annotation-overlay]'

export function isOwnElement(el: Element): boolean {
  for (const host of hosts) {
    if (host === el || host.contains(el)) {
      return true
    }
  }
  return Boolean(el.closest?.(ANNOTATION_OVERLAY_HOST_SELECTOR))
}

/** Every host the extension draws into: registered hosts plus the bridge's badge overlay. */
export function getOwnOverlayNodes(): HTMLElement[] {
  return [
    ...hosts,
    ...document.querySelectorAll<HTMLElement>(ANNOTATION_OVERLAY_HOST_SELECTOR)
  ]
}

/** Hides every registered host and returns a function that restores them. */
export function hideOwnHosts(): () => void {
  const previous = new Map<HTMLElement, string>()
  for (const host of getOwnOverlayNodes()) {
    previous.set(host, host.style.display)
    host.style.display = 'none'
  }
  return () => {
    for (const [host, display] of previous) {
      host.style.display = display
    }
  }
}

/** The element that actually received a keyboard event, looking through shadow roots. */
export function getKeyboardEventTarget(event: Event): EventTarget | null {
  const path = event.composedPath?.()
  return path && path.length > 0 ? (path[0] ?? null) : event.target
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object' || !('closest' in target)) {
    return false
  }
  const element = target as Element
  if ((element as HTMLElement).isContentEditable) {
    return true
  }
  return !!element.closest(
    'input, textarea, select, [contenteditable=""], [contenteditable="true"]'
  )
}
