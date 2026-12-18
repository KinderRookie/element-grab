import type { BrowserDomNavDirection } from '@/shared/browser-dom-navigation'
import type {
  BrowserGrabLabelAvoidArea,
  BrowserGrabPayload,
  BrowserGrabRect
} from '@/shared/browser-grab-types'
import type { ReactMetadata } from './react-bridge'

export type PickerBridge = {
  /** MAIN-world React fiber read for `el` (see react-bridge.ts). */
  getReactMetadata: (el: Element) => ReactMetadata
  /** The extension's own UI: never hit, never a DOM-nav stop, its input is left alone. */
  isOwnElement: (el: Element) => boolean
  /**
   * The extension's own hosts, hidden with the picker's host by a pick's 'hide' action (Orca hides
   * its [data-orca-browser-annotation-overlay] nodes there). The picker's host may be included.
   */
  overlayNodes: () => ArrayLike<HTMLElement> | Iterable<HTMLElement>
  /**
   * Extension addition (frame-delegation.ts): asked for every hover hit before it is outlined.
   * True means the caller resolves it (a frame the picker cannot see into) and outlines it with
   * showDelegatedHighlight; the picker then has no current element, so extractHover answers
   * null and a pick on it cancels: the caller must take such clicks before the picker does.
   */
  delegateHit?: (el: Element, clientX: number, clientY: number) => boolean
}

/** The hover outline's box and label for one element, in the top document's viewport. */
export type PickerElementDescription = { rect: BrowserGrabRect; label: string }

/** A pick's box in the top document's viewport (Orca: PickedSnapshot). */
export type PickedSnapshot = {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
}

/** A pick's raw (unclamped) payload; `payload.page.capturedAt` is its marker. */
export type PickResponse = {
  payload: BrowserGrabPayload
  /** Right-click: open the action menu instead of copying. */
  contextMenu: boolean
  /** Shift/Cmd/Ctrl-click: add to the multi-selection; the picker stays live. */
  additive: boolean
}

/** One picked (or hovered / navigated-to) element's private control. */
export type PickControl = {
  /** The pick's response, once: later reads return null. */
  (action: 'payload'): PickResponse | null
  /** The original node is still connected, in the same document, reachable from the top one. */
  (action: 'present'): boolean
  (action: 'snapshot'): PickedSnapshot | false
  /** Hides the picker and bridge.overlayNodes() for a capture; false if gone or already hidden. */
  (action: 'hide', captureId: string): PickedSnapshot | false
  /** Undoes 'hide' with the same id; false otherwise. */
  (action: 'restore', captureId: string): boolean
}

/** awaitClick's answer when no element was picked. */
export type PickerCancelled = {
  __orcaCancelled: true
  /** Set by cancelAwait(false): the overlay (and a frozen outline) stays. */
  __orcaPreserveOverlay?: boolean
}

/** Orca's private picker control (the ARM script's completion value), unchanged. */
export type PickerControl = {
  /** Cancels a pending await and removes the overlay; true when the host is detached. */
  (action: 'teardown'): boolean
  /**
   * The next pick: a mouse click / right-click on the page or Enter on the hovered or DOM-nav
   * element. Queued additive clicks resolve first. A non-additive pick freezes the outline and
   * stops pointer input; an additive one keeps the picker live for the next awaitClick. An empty
   * pick tears the picker down and resolves cancelled. Rejects when extraction throws (after
   * tearing down). A new awaitClick cancels the previous one with the overlay preserved.
   */
  (action: 'awaitClick'): Promise<PickControl | PickerCancelled>
  /** Settles a pending await as cancelled; `removeOverlay === false` keeps the overlay. */
  (action: 'cancelAwait', removeOverlay?: boolean): true
  /** The element under the pointer (or DOM-nav cursor), marked with data-element-grab-hover. */
  (action: 'extractHover'): PickControl | null
  /** Steps the hovered or frozen element; a frozen selection moves with it. */
  (action: 'navigateDom', direction: BrowserDomNavDirection): PickControl | null
  /**
   * Where the palette covers the page, in `frameWidth` x `frameHeight` pixels (window.innerWidth /
   * innerHeight here); the hover label is placed out of it. Null clears it.
   */
  (action: 'setLabelAvoidArea', area: BrowserGrabLabelAvoidArea | null): true
}

export type Picker = {
  /** The overlay's host (#__element-grab-host), appended to <html>; the caller may re-slot it. */
  host: HTMLElement
  control: PickerControl
  /**
   * Extension addition: the extractor every pick and hover read uses (Orca parity tests). Throws
   * when `el` has no visible box in the top document's viewport (e.g. clipped by its frame).
   */
  extractPayload: (el: Element) => BrowserGrabPayload
  /** Extension addition (frame delegation): the hover box and label; null when not visible. */
  describeElement: (el: Element) => PickerElementDescription | null
  /** Extension addition (frame delegation): outline a caller-measured box; null hides it. */
  showDelegatedHighlight: (rect: BrowserGrabRect | null, label: string) => void
  /** Extension addition (frame delegation): outline `el` as a hover would. */
  highlightElement: (el: Element) => void
  /** Extension addition (frame delegation): freeze as a pick does, keeping the current outline. */
  freezeHighlight: (selectionId: string) => void
}

/** Extension addition: the input-less build, for a helper that only extracts and describes. */
export type PickerExtractor = Pick<Picker, 'extractPayload' | 'describeElement'>

/** What the input-less build reads: only the React bridge is used. */
export type PickerExtractorBridge = Pick<PickerBridge, 'getReactMetadata'> & Partial<PickerBridge>

/** Arms the picker: overlay attached and window capture listeners live until 'teardown'. */
export function installPicker(bridge: PickerBridge, options?: { input?: true }): Picker
/**
 * Builds only the extractor and describer: no host attached, no top-layer overlay, no window
 * listeners, nothing to tear down. For a subframe helper that must never take that frame's input.
 */
export function installPicker(
  bridge: PickerExtractorBridge,
  options: { input: false }
): PickerExtractor
