// Stands in for Orca's keybinding matcher. The extension's grab and annotate chords are
// chrome.commands (the user rebinds them at chrome://extensions/shortcuts); the service worker
// relays them to App, which hands them to the tool switch. No in-page keydown matches them.
export function keybindingMatchesAction(..._args: unknown[]): boolean {
  return false
}
