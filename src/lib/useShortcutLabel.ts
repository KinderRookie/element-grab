// Stands in for Orca's useShortcutLabel. Orca formats its own keybindings; the extension's chords
// are chrome.commands, which only the service worker can read. App passes their labels in once
// it has them (setShortcutLabels), and the hooks read them here under Orca's action ids.
import { useSyncExternalStore } from 'react'

export type ShortcutActionId = 'browser.grabElement' | 'browser.annotateElement' | 'browser.markup'

let labels: Partial<Record<ShortcutActionId, string>> = {}
const listeners = new Set<() => void>()

export function setShortcutLabels(next: Partial<Record<ShortcutActionId, string>>): void {
  labels = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The chord's label, or null when the user has left it unbound. */
export function useOptionalShortcutLabel(actionId: ShortcutActionId): string | null {
  return useSyncExternalStore(subscribe, () => labels[actionId] || null)
}
