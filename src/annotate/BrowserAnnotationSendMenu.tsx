// After Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/delivery/BrowserAnnotationSendMenu.tsx.
// Orca's "Send N notes" menu hands the notes to an agent. The extension's notes leave by Copy, so
// the same menu is a Copy menu: Include page details, then Copy notes and Clear notes.
import React from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/ui/primitives/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/ui/primitives/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/primitives/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { NotesMenuCopyClearItems, useClearNotesConfirm } from './notes-copy-clear'
import { BrowserAnnotationSendMenuContent } from './BrowserAnnotationSendMenuContent'
import type { BrowserAnnotationsClearRequest } from './use-browser-page-annotation-send'

/** The menu beside the tray's Copy button (page details, Copy, Clear); hidden without annotations. */
export function BrowserAnnotationSendMenu({
  annotationCount,
  open,
  onOpenChange,
  includePageDetails,
  onIncludePageDetailsChange,
  onCopy,
  createClearRequest
}: {
  annotationCount: number
  open: boolean
  onOpenChange: (open: boolean) => void
  includePageDetails: boolean
  onIncludePageDetailsChange: (include: boolean) => void
  onCopy: () => void
  createClearRequest: () => BrowserAnnotationsClearRequest
}): React.JSX.Element | null {
  const t = useTranslate()
  const clearConfirm = useClearNotesConfirm()
  return (
    <>
      {annotationCount > 0 ? (
        <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={t('browser.annotatePalette.copyOptions', 'Copy options')}
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('browser.annotatePalette.copyOptions', 'Copy options')}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="min-w-[180px]">
            <BrowserAnnotationSendMenuContent
              includePageDetails={includePageDetails}
              onIncludePageDetailsChange={onIncludePageDetailsChange}
            />
            <NotesMenuCopyClearItems
              onCopy={onCopy}
              onClear={() => clearConfirm.requestClear(createClearRequest())}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {clearConfirm.dialog}
    </>
  )
}
