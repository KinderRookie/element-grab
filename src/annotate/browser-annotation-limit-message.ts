// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/delivery/browser-annotation-limit-message.ts.
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { GRAB_BUDGET } from '@/shared/browser-grab-types'

export const browserAnnotationLimitMessage = (t: Translate = translate): string =>
  t(
    'auto.components.browser.pane.annotate.use.browser.page.grab.annotations.limitReached',
    'Limit of {{limit}} annotations reached. Send, delete or clear some to add more.',
    { limit: GRAB_BUDGET.annotationsMaxPerPage }
  )
