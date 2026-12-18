// Stand-in for Orca's src/renderer/src/i18n/use-ui-language-revision.ts: the UI language never
// changes in the extension, so memoized components have no revision to track.
export function useUiLanguageRevision(): number {
  return 0
}
