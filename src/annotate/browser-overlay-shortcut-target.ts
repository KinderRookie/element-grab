// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/describe-page/browser-overlay-shortcut-target.ts.
import { resolveKeyTarget } from '@/lib/key-target'
import type { BrowserChromeShortcutScope } from './browser-page-types'

export function browserOverlayOwnsShortcutTarget(
  target: EventTarget | null,
  overlayTabId: string
): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  return (
    target.closest('[data-browser-overlay-tab-id]')?.getAttribute('data-browser-overlay-tab-id') ===
    overlayTabId
  )
}

/** Whether a pane in this shortcut scope should answer a chrome-focus chord. */
export function browserChromeShortcutOwnsEvent(
  chromeShortcutScope: BrowserChromeShortcutScope,
  event: Event,
  workspaceId: string
): boolean {
  return (
    // Why: the floating panel sits over the focused split, so its chords belong to its own browser.
    // (Orca also skips its floating terminal panel here; the extension has none.)
    chromeShortcutScope === 'focused' ||
    ((chromeShortcutScope === 'owned-target' || chromeShortcutScope === 'owned-target-focused') &&
      browserOverlayOwnsShortcutTarget(resolveKeyTarget(event.target), workspaceId))
  )
}
