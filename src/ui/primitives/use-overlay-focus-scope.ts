import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type RefCallback,
  type RefObject
} from 'react'
import { useComposedRefs } from 'radix-ui/internal'
import {
  markOverlayExitInterrupted,
  recordOverlayFocusScopeCleanup,
  registerOverlayFocusOwner
} from '@/lib/overlay-focus-ownership'

// Stand-in for Orca's window-park visibility (Electron minimize/stale-visibility tracking): a hidden
// tab is the only case where a page suppresses the exit animation.
function isWindowAnimationSuppressed(): boolean {
  return document.hidden
}

export const OverlayFocusScope = createContext<RefObject<HTMLDivElement | null> | null>(null)

export const OverlayActivityOwner = createContext<
  ((overlay: HTMLElement, open: boolean) => void) | null
>(null)

export function useOverlayFocusScope(forwardedRef?: Ref<HTMLDivElement>): {
  ref: RefCallback<HTMLDivElement>
  scope: RefObject<HTMLDivElement | null>
} {
  const parent = useContext(OverlayFocusScope)
  const activityOwner = useContext(OverlayActivityOwner)
  const scope = useRef<HTMLDivElement>(null)
  const [owner, setOwner] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (owner) {
      registerOverlayFocusOwner(owner, () => parent?.current ?? null)
      const reportActivity = () => activityOwner?.(owner, owner.dataset.state !== 'closed')
      reportActivity()
      const observer = new MutationObserver(() => {
        reportActivity()
        if (owner.dataset.state === 'open') {
          registerOverlayFocusOwner(owner, () => parent?.current ?? null)
        }
      })
      observer.observe(owner, { attributes: true, attributeFilter: ['data-state'] })
      return () => {
        observer.disconnect()
        // Exits started after suppression have no animation for the visibility listener to settle.
        if (isWindowAnimationSuppressed()) {
          markOverlayExitInterrupted(owner)
        } else {
          recordOverlayFocusScopeCleanup(owner)
        }
        activityOwner?.(owner, false)
      }
    }
    return undefined
  }, [activityOwner, owner, parent])
  const ref = useComposedRefs(forwardedRef, scope, setOwner)
  return { ref, scope }
}
