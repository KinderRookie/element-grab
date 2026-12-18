// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/palette/browser-annotate-palette-send.tsx.
import { ChevronDown, Copy } from 'lucide-react'
import { Button } from '@/ui/primitives/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/ui/primitives/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { PALETTE_TOOLTIP_OFFSET_PX } from './palette-placement'

/** Annotate's palette actions: the note count, which opens the notes list, and the Copy menu
 * (Orca's Send with the agent menu; the extension's notes leave by Copy). */
export function BrowserAnnotatePaletteNotes({
  count,
  short,
  onShowNotes,
  notesOpen,
  sendOpen,
  onSendOpenChange,
  sendDisabled,
  sendMenu,
  popupSide = 'top',
  tooltipOffset = PALETTE_TOOLTIP_OFFSET_PX
}: {
  count: number
  /** Narrow palette: the count without the word, Copy as an icon. */
  short: boolean
  onShowNotes: () => void
  /** The notes list is open (the chip toggles it). */
  notesOpen: boolean
  sendOpen: boolean
  onSendOpenChange: (open: boolean) => void
  sendDisabled: boolean
  /** The Copy menu's items. */
  sendMenu: React.ReactNode
  popupSide?: 'top' | 'bottom'
  tooltipOffset?: number
}): React.JSX.Element {
  const t = useTranslate()
  const side = popupSide
  const menuOffset = tooltipOffset > PALETTE_TOOLTIP_OFFSET_PX ? tooltipOffset - 6 : 4
  const countLabel =
    count === 1
      ? t('browser.annotatePalette.noteCountOne', '1 note')
      : t('browser.annotatePalette.noteCount', '{{count}} notes', { count })
  const sendLabel = t(
    'auto.components.browser.pane.annotate.browser.page.annotation.tray.copyFeedback',
    'Copy feedback'
  )
  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        className="shrink-0"
        onClick={onShowNotes}
        aria-expanded={notesOpen}
        data-browser-annotate-notes-chip
        // The narrow chip shows a bare number; its name still says what it counts.
        aria-label={countLabel}
        title={t('browser.annotatePalette.showNotes', 'Show notes')}
      >
        {short ? count : countLabel}
      </Button>
      <DropdownMenu modal={false} open={sendOpen} onOpenChange={onSendOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button
            size={short ? 'icon-xs' : 'xs'}
            className="shrink-0"
            disabled={sendDisabled}
            aria-label={sendLabel}
            title={sendLabel}
          >
            <Copy className="size-3.5" />
            {short ? null : t('components.notes.sendButton.copyShort', 'Copy')}
            {short ? null : <ChevronDown className="size-3.5" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          side={side}
          sideOffset={menuOffset}
          className="min-w-[180px]"
        >
          {sendMenu}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
