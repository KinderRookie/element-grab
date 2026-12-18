import { useCallback, useEffect } from 'react'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/app-keyboard-router'
import { getKeyboardEventTarget, isEditableKeyboardTarget } from '@/grab/own-ui'
import { interceptAnnotateEscape } from '@/annotate/annotate-escape-interceptor'
import {
  annotateEditOwner,
  eventTargetInAnnotateEscapeOverlay,
  keyEventBelongsToOtherAnnotatePage
} from '@/annotate/annotate-esc-ownership'
import { layoutLetterFromKeyEvent } from '@/shared/layout-letter'

export type PendingText = { x: number; y: number; initial: string }

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}

export type MarkupKeyboardParams = {
  pendingText: PendingText | null
  setPendingText: (value: PendingText | null) => void
  undo: () => void
  redo: () => void
  onCancel: () => void
  /** The page this drawing belongs to; Undo/Redo and Esc act only for keys that resolve to it. */
  ownerPageId?: string
}

// Escape dismisses pending text before exiting; undo/redo follow platform shortcuts.
// Extension: the page and the tool UI share one document (no guest webview), so Orca's guest-Escape
// relay has no counterpart, and keys from the tool UI's shadow root are read at their real target.
export function useMarkupKeyboardShortcuts(params: MarkupKeyboardParams): void {
  const { pendingText, setPendingText, undo, redo, onCancel, ownerPageId } = params
  const exitOnEscape = useCallback(() => {
    if (pendingText) {
      setPendingText(null)
      return
    }
    if (ownerPageId && interceptAnnotateEscape(ownerPageId)) {
      return
    }
    onCancel()
  }, [onCancel, ownerPageId, pendingText, setPendingText])

  useEffect(() => {
    const isMac = navigator.userAgent.includes('Mac')
    // Capture-phase app listener runs before page shortcuts can claim Cmd/Ctrl+Z.
    const onUndoRedoKeyDown = (event: KeyboardEvent) => {
      const target = getKeyboardEventTarget(event)
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        isTypingTarget(target) ||
        (ownerPageId !== undefined && annotateEditOwner(target) !== ownerPageId)
      ) {
        return
      }
      const mod = isMac ? event.metaKey : event.ctrlKey
      if (mod && !event.altKey && layoutLetterFromKeyEvent(event) === 'z') {
        event.preventDefault()
        event.stopPropagation()
        if (event.shiftKey) {
          redo()
        } else {
          undo()
        }
      }
    }
    // Capture-phase app listener runs ahead of open hover tooltips (e.g. Done (Esc)).
    const onEscapeKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return
      }
      const target = getKeyboardEventTarget(event)
      // An IME composition ends on Esc; an open menu, popover, dialog or input keeps its own Esc.
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        event.defaultPrevented ||
        (ownerPageId !== undefined && keyEventBelongsToOtherAnnotatePage(target, ownerPageId)) ||
        eventTargetInAnnotateEscapeOverlay(target)
      ) {
        return
      }
      const inMarkupOverlay =
        target instanceof Element && Boolean(target.closest('[data-orca-markup-overlay]'))
      if (isEditableKeyboardTarget(target) && !(pendingText && inMarkupOverlay)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      exitOnEscape()
    }
    addAppKeyListener('keydown', onUndoRedoKeyDown)
    addAppKeyListener('keydown', onEscapeKeyDown)
    return () => {
      removeAppKeyListener('keydown', onUndoRedoKeyDown)
      removeAppKeyListener('keydown', onEscapeKeyDown)
    }
  }, [pendingText, undo, redo, ownerPageId, exitOnEscape])
}
