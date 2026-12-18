// Types from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/assemble-chrome/toolbar/browser-annotate-tool-button.tsx.
// Orca's toolbar button is replaced by the extension's palette; the props it passed stay.
import type { GrabIntent } from '@/shared/browser-grab-types'

export type BrowserChromeElementTools = {
  /** The intent the picker is armed for right now, or null when it is idle. */
  activeIntent: GrabIntent | null
  onStartIntent: (intent: GrabIntent) => void
  disabled: boolean
  grabShortcutLabel: string
  /** Omitted where the annotate chord isn't wired (the workspace doc preview). */
  annotateShortcutLabel?: string
  annotationCount: number
}

export type BrowserChromeMarkupTool = {
  active: boolean
  disabled: boolean
  onToggle: () => void
  /** Only the owning visible browser pane may consume the discovery hint; hidden panes misplace it and previews would spend it prematurely. */
  canShowDiscoveryHint: boolean
}

export type BrowserChromeNoteActions = {
  onCopyAll: () => void
  onClear: () => void
}
