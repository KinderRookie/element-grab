// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): components/editor/review-note-delivery/notes-copy-clear.tsx
// and store/slices/diff-comments/clear-notes-failed-toast.ts; the review-note (diff) parts are dropped.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Trash2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Button } from '@/ui/primitives/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/ui/primitives/dialog'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/ui/primitives/dropdown-menu'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
// Why one id: repeat failures replace each other, and a later successful clear can take it down.
const CLEAR_NOTES_FAILED_TOAST_ID = 'clear-notes-failed'

function showClearNotesFailedToast(): void {
  toast.error(
    translate('auto.components.right.sidebar.SourceControl.eae7a1da5f', 'Failed to clear notes.'),
    { id: CLEAR_NOTES_FAILED_TOAST_ID }
  )
}

function dismissClearNotesFailedToast(): void {
  toast.dismiss(CLEAR_NOTES_FAILED_TOAST_ID)
}

/** Copy and Clear at the bottom of a send menu. */
export function NotesMenuCopyClearItems({
  onCopy,
  onClear
}: {
  onCopy: () => void
  onClear: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onCopy}>
        <Copy className="size-3.5" />
        {t('components.notes.sendButton.copyNotes', 'Copy notes')}
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={onClear}>
        <Trash2 className="size-3.5" />
        {t('components.notes.sendButton.clearNotes', 'Clear notes…')}
      </DropdownMenuItem>
    </>
  )
}

export function ClearNotesDialog({
  open,
  description,
  isClearing,
  onConfirm,
  onDismiss
}: {
  open: boolean
  description: string
  isClearing: boolean
  onConfirm: () => void
  onDismiss: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isClearing) {
          onDismiss()
        }
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t('auto.components.editor.CombinedDiffViewer.948a5fd6c8', 'Clear Notes')}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDismiss} disabled={isClearing}>
            {t('auto.components.editor.CombinedDiffViewer.0f806a2ab1', 'Cancel')}
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={isClearing}>
            <Trash2 className="size-4" />
            {t('auto.components.editor.CombinedDiffViewer.948a5fd6c8', 'Clear Notes')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export type NotesClearRequest = { description: string; clear: () => Promise<boolean> }

async function runClear(pending: NotesClearRequest): Promise<boolean> {
  try {
    return await pending.clear()
  } catch (error) {
    console.error('Failed to clear notes:', error)
    return false
  }
}

/**
 * Asks before clearing. The request carries the exact notes to clear, captured when the
 * user picked Clear, so notes added while the dialog is open stay.
 */
export function useClearNotesConfirm(): {
  requestClear: (pending: NotesClearRequest) => void
  dialog: React.JSX.Element | null
} {
  const [pending, setPending] = useState<NotesClearRequest | null>(null)
  const [isClearing, setIsClearing] = useState(false)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const confirm = useCallback(async (): Promise<void> => {
    if (!pending || isClearing) {
      return
    }
    setIsClearing(true)
    const ok = await runClear(pending)
    if (!mountedRef.current) {
      return
    }
    setIsClearing(false)
    if (ok) {
      dismissClearNotesFailedToast()
      setPending(null)
    } else {
      showClearNotesFailedToast()
    }
  }, [isClearing, pending])

  return {
    requestClear: setPending,
    dialog: pending ? (
      <ClearNotesDialog
        open={pending !== null}
        description={pending?.description ?? ''}
        isClearing={isClearing}
        onConfirm={() => void confirm()}
        onDismiss={() => setPending(null)}
      />
    ) : null
  }
}
