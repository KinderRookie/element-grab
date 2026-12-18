// Stand-in for Orca's src/renderer/src/i18n/use-translate.ts: the extension ships English only and
// has no I18nProvider, so the hook returns the module-level translate() (Orca's fallback outside one).
import { translate } from './i18n'

export type Translate = typeof translate

export function useTranslate(): Translate {
  return translate
}
