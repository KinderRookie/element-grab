// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/describe-page/browser-page-types.ts,
// narrowed to the grab/annotate types. The Electron webview ref becomes any measurable element.
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react'
import type { BrowserDomNavDirection } from '@/shared/browser-dom-navigation'
import type {
  BrowserAnnotationIntent,
  BrowserGrabPayload,
  BrowserPageAnnotation,
  GrabIntent
} from '@/shared/browser-grab-types'
import type { GrabModeHook } from '@/grab/useGrabMode'
import type { BrowserOverlayViewport, OverlayRectSource } from './browser-annotation-geometry'
import type { BrowserAnnotationsClearRequest } from './use-browser-page-annotation-send'

export type { GrabIntent } from '@/shared/browser-grab-types'

export type BrowserPageGrabToastState = {
  message: string
  type: 'success' | 'error'
  x: number
  y: number
  below: boolean
  payload: BrowserGrabPayload | null
  /** A text copy, the only success the palette's Copy button reports as Copied. */
  copied?: boolean
}

/** Shows the toast beside the element; `copied` marks a text copy (see BrowserPageGrabToastState). */
export type ShowGrabToast = (
  message: string,
  type: BrowserPageGrabToastState['type'],
  payload?: BrowserGrabPayload | null,
  copied?: boolean
) => void

export type BrowserPageGrabAnnotationsOptions = {
  /** Scopes the stored annotations. Stable for the life of the surface. */
  browserTabId: string
  /** Guest target ID defaults to the annotation scope. */
  toolTargetId?: string
  isActive: boolean
  grab: GrabModeHook
  containerRef: MutableRefObject<HTMLDivElement | null>
  trackingContainer?: HTMLDivElement | null
  trackingScroller?: HTMLDivElement | null
  /** The page's drawn surface; in the extension, any element covering the viewport. */
  guestSurfaceRef: RefObject<OverlayRectSource | null>
  setBrowserOverlayViewport: Dispatch<SetStateAction<BrowserOverlayViewport>>
  browserAnnotationsLength: number
}

export type BrowserPageGrabAnnotations = {
  grabIntent: GrabIntent
  startGrabIntent: (nextIntent: GrabIntent) => void
  pendingAnnotationPayload: BrowserGrabPayload | null
  setPendingAnnotationPayload: Dispatch<SetStateAction<BrowserGrabPayload | null>>
  /** Elements accumulated via multi-selection (Shift/Cmd/Ctrl+click or + Add element). */
  selectedPayloads: BrowserGrabPayload[]
  handleOpenPendingFromSelection: () => void
  handlePickMoreElements: () => void
  handleRemoveSelectedElement: (index: number) => void
  handleClearSelectedElements: () => void
  handleCopySelectedElements: () => boolean
  handleCutSelectedElements: () => boolean
  handleNavigateGrabSelection?: (direction: BrowserDomNavDirection) => void
  grabToast: BrowserPageGrabToastState | null
  setGrabToast: Dispatch<SetStateAction<BrowserPageGrabToastState | null>>
  grabToastTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | undefined>
  dismissGrabToast: () => void
  /** Copies a grab screenshot; `onSettled` runs only while that copy still owns the toast. */
  copyGrabScreenshot: (dataUrl: string, onSettled: (copied: boolean) => void) => void
  /** Copies the picker's current pick, or a pick the palette still holds after the picker rearmed. */
  handleGrabCopy: (held?: BrowserGrabPayload) => void
  handleGrabCopyScreenshot: (held?: BrowserGrabPayload) => void
  grabMenuActionTakenRef: MutableRefObject<boolean>
  handleAddBrowserAnnotation: (
    comment: string,
    intent: BrowserAnnotationIntent,
    imagePaths?: string[]
  ) => void
  handleCancelPendingBrowserAnnotation: () => void
  cancelPendingBrowserCapture: () => void
  handleGrabActionShortcut: (key: 'c' | 's') => void
}

/** Which pane answers a chrome chord. The extension has one page, so its tools are 'focused'. */
export type BrowserChromeShortcutScope =
  | 'focused'
  | 'inactive'
  | 'owned-target'
  | 'owned-target-focused'

/** Orca's tray props without the agent hand-off (the extension's notes leave by Copy). */
export type BrowserPageAnnotationTrayProps = {
  /** Bumped by the palette's note count: expand the list and move focus to it. */
  revealSignal?: number
  /** Set while the annotate palette owns the list: Esc closes it. */
  onDismiss?: () => void
  /** Where the list sits when opened from the palette's note count (under the chip); default bottom-right. */
  placement?: React.CSSProperties
  browserAnnotations: BrowserPageAnnotation[]
  currentUrl?: string
  annotationTraySendOpen: boolean
  handleAnnotationTraySendOpenChange: (open: boolean) => void
  includePageDetails: boolean
  handleIncludePageDetailsChange: (include: boolean) => void
  handleCopyBrowserAnnotations: () => void
  browserAnnotationsCopied: boolean
  createBrowserAnnotationsClearRequest: () => BrowserAnnotationsClearRequest
  handleDeleteBrowserAnnotation: (annotationId: string) => void
  handleUpdateBrowserAnnotation: (
    annotationId: string,
    comment: string,
    intent: BrowserAnnotationIntent,
    imagePaths: string[]
  ) => void
}
