// Ported from Orca (MIT, (c) 2026 Lovecast Inc.):
// src/renderer/src/components/browser-pane/annotate/browser-guest-tools-transport.ts.
// Orca picks between its local IPC and a remote runtime here; the extension has one transport,
// the in-process picker in src/grab/browser-api.ts. The method shapes are Orca's BrowserGrabApi.
import type {
  BrowserAwaitGrabSelectionArgs,
  BrowserCancelGrabArgs,
  BrowserCaptureSelectionScreenshotArgs,
  BrowserCaptureSelectionScreenshotResult,
  BrowserExtractHoverArgs,
  BrowserExtractHoverResult,
  BrowserGrabActionShortcutArgs,
  BrowserGrabPickedElementPresentArgs,
  BrowserGrabResult,
  BrowserNavigateGrabArgs,
  BrowserNavigateGrabResult,
  BrowserSetGrabLabelAvoidAreaArgs,
  BrowserSetGrabModeArgs,
  BrowserSetGrabModeResult,
  GrabIntent
} from '@/shared/browser-grab-types'
import type { BrowserSetAnnotationViewportBridgeArgs } from '@/shared/browser-annotation-viewport-bridge-contract'
import { browserApi } from '@/grab/browser-api'

export type BrowserGuestToolsTransport = {
  grabPickedElementPresent: (args: BrowserGrabPickedElementPresentArgs) => Promise<boolean | null>
  onGrabPolicyRetired: (
    callback: (args: { browserPageId: string; requestId?: string }) => void
  ) => () => void
  setGrabMode: (args: BrowserSetGrabModeArgs) => Promise<BrowserSetGrabModeResult>
  awaitGrabSelection: (args: BrowserAwaitGrabSelectionArgs) => Promise<BrowserGrabResult>
  cancelGrab: (args: BrowserCancelGrabArgs) => Promise<boolean>
  setGrabLabelAvoidArea: (args: BrowserSetGrabLabelAvoidAreaArgs) => Promise<boolean>
  captureSelectionScreenshot: (
    args: BrowserCaptureSelectionScreenshotArgs
  ) => Promise<BrowserCaptureSelectionScreenshotResult>
  extractHoverPayload: (args: BrowserExtractHoverArgs) => Promise<BrowserExtractHoverResult>
  navigateGrabSelection: (args: BrowserNavigateGrabArgs) => Promise<BrowserNavigateGrabResult>
  setAnnotationViewportBridge: (args: BrowserSetAnnotationViewportBridgeArgs) => Promise<boolean>
  /** Orca: chords main forwards from a focused page. The extension's chords go to App. */
  onGrabModeToggle: (callback: (browserPageId: string, intent: GrabIntent) => void) => () => void
  onGrabActionShortcut: (callback: (args: BrowserGrabActionShortcutArgs) => void) => () => void
}

export const ipcBrowserGuestToolsTransport: BrowserGuestToolsTransport = browserApi
