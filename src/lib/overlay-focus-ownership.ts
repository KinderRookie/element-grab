// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): src/renderer/src/lib/overlay-interaction/overlay-focus-ownership.ts.
// Only the part the overlay primitives call. Orca's window-wide owner queries (getOverlayFocusOwners and
// friends, built on visible-overlay.ts) serve its terminal/editor focus restoration and are not ported.

const overlayParents = new WeakMap<HTMLElement, () => HTMLElement | null>()
const dismissedOwners = new WeakSet<HTMLElement>()
let hideGeneration = 0
const exitGenerations = new WeakMap<Element, number | 'interrupted'>()
const listeners = new Set<() => void>()

type FocusEventHandler = (event: Event) => void

/** Portaled descendants belong to the same focus scope as their containing surface. */
export function overlayFocusContains(owner: HTMLElement, target: Element): boolean {
  for (let scope: Element | null = target; scope;) {
    if (owner.contains(scope)) {
      return true
    }
    scope =
      (scope instanceof HTMLElement ? overlayParents.get(scope)?.() : undefined) ??
      scope.parentElement
  }
  return false
}

const closeListeners = new Set<(owner: HTMLElement | null) => void>()

/** Only real closes of the shared overlay primitives (after their focus restore), with the closed content. */
export function subscribeOverlayCloses(listener: (owner: HTMLElement | null) => void): () => void {
  closeListeners.add(listener)
  return () => {
    closeListeners.delete(listener)
  }
}

/** Fires when an overlay primitive registers or closes (Orca also observes DOM mutations; not ported). */
export function subscribeOverlayFocusChanges(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function registerOverlayFocusOwner(
  owner: HTMLElement,
  parent?: () => HTMLElement | null
): void {
  if (parent) {
    overlayParents.set(owner, parent)
  } else {
    overlayParents.delete(owner)
  }
  dismissedOwners.delete(owner)
  exitGenerations.delete(owner)
  queueMicrotask(() => listeners.forEach((listener) => listener()))
}

export function markOverlayWindowHidden(): void {
  hideGeneration += 1
}

export function markOverlayExitInterrupted(owner: Element): void {
  exitGenerations.set(owner, 'interrupted')
}

// Radix dispatches unmount autofocus on a timer, after the owner has left the document.
export function recordOverlayFocusScopeCleanup(owner: HTMLElement): void {
  if (!exitGenerations.has(owner)) {
    exitGenerations.set(owner, hideGeneration)
  }
}

// Only override Radix's focus return. Callers must still run cleanup after a canceled close.
export function restoreFocusOnClose(event: Event, restore: () => void): void {
  if (event.defaultPrevented) {
    return
  }
  event.preventDefault()
  restore()
}

/** The focused element itself, looking through open shadow roots (the extension UI lives in one). */
function deepActiveElement(doc: Document): Element | null {
  let active: Element | null = doc.activeElement
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement
  }
  return active
}

export function handleOverlayCloseAutoFocus(event: Event, handler?: FocusEventHandler): void {
  const owner = event.target
  // A freeze can defer Radix's unmount autofocus until another surface has claimed focus.
  if (owner instanceof HTMLElement) {
    const generation = exitGenerations.get(owner)
    exitGenerations.delete(owner)
    const { body, documentElement } = owner.ownerDocument
    const activeElement = deepActiveElement(owner.ownerDocument)
    if (
      generation !== undefined &&
      generation !== hideGeneration &&
      activeElement?.isConnected &&
      activeElement !== body &&
      activeElement !== documentElement &&
      !overlayFocusContains(owner, activeElement)
    ) {
      event.preventDefault()
    }
  }
  handler?.(event)
  // Radix restores the trigger after this callback returns; deliver the handoff afterward.
  queueMicrotask(() => {
    if (owner instanceof HTMLElement) {
      dismissedOwners.add(owner)
    }
    listeners.forEach((listener) => listener())
    const closed = owner instanceof HTMLElement ? owner : null
    closeListeners.forEach((listener) => listener(closed))
  })
}
