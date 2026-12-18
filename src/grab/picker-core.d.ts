import type { BrowserGrabPayload, BrowserGrabRect } from '@/shared/browser-grab-types'
import type { ReactMetadata } from './react-bridge'

export type PickerBridge = {
  getReactMetadata: (el: Element) => ReactMetadata
  isOwnElement: (el: Element) => boolean
  /**
   * Called for every hit before it is outlined. Returning true means the caller resolves it
   * (an iframe it can see into) and draws the box itself with showDelegatedHighlight.
   */
  delegateHit?: (el: Element, clientX: number, clientY: number) => boolean
}

/** The hover outline's box and label for one element, in this document's viewport. */
export type PickerElementDescription = { rect: BrowserGrabRect; label: string }

/** The object Orca's ARM script stored on window.__orcaGrab. */
export type PickerApi = {
  host: HTMLElement
  extractPayload: (el: Element) => BrowserGrabPayload
  describeElement: (el: Element) => PickerElementDescription
  getCurrentElement: () => Element | null
  showDelegatedHighlight: (rect: BrowserGrabRect | null, label: string) => void
  highlightElement: (el: Element) => void
  freezeHighlight: (selectionId: string) => void
  cleanup: () => void
  cancelAwait?: () => void
}

export function installPicker(bridge: PickerBridge): PickerApi
