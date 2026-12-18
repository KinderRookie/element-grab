// Stands in for Orca's useGuestEscape. Orca's main hands back an Escape typed in the focused page,
// which never reaches the renderer; here the page's keys reach this window's listeners directly.
export function useGuestEscape(
  _browserPageId: string,
  _enabled: boolean,
  _onEscape: () => void
): void {}
