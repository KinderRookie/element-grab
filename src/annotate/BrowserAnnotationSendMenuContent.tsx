// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/delivery/BrowserAnnotationSendMenuContent.tsx.
// The agent targets are dropped (the extension has no agent to deliver to); what stays is the
// output choice the copied notes follow.
import React from 'react'
import { DropdownMenuCheckboxItem } from '@/ui/primitives/dropdown-menu'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'

export type BrowserAnnotationSendMenuContentProps = {
  includePageDetails: boolean
  onIncludePageDetailsChange: (include: boolean) => void
}

export function browserAnnotationCopyTooltip(
  includePageDetails: boolean,
  t: Translate = translate
): string {
  return includePageDetails
    ? t(
        'auto.components.browser.pane.annotate.browser.page.annotation.tray.copyFeedbackWithPageDetails',
        'Copy feedback with page details'
      )
    : t(
        'auto.components.browser.pane.annotate.browser.page.annotation.tray.copyFeedback',
        'Copy feedback'
      )
}

export function BrowserAnnotationSendMenuContent({
  includePageDetails,
  onIncludePageDetailsChange
}: BrowserAnnotationSendMenuContentProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenuCheckboxItem
      checked={includePageDetails}
      onCheckedChange={onIncludePageDetailsChange}
      onSelect={(event) => event.preventDefault()}
    >
      {t(
        'auto.components.browser.pane.annotate.browser.page.annotation.tray.includePageDetails',
        'Include page details'
      )}
    </DropdownMenuCheckboxItem>
  )
}
