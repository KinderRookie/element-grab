// Composition root for the injected UI. Mirrors Orca's guest-tools wiring for a page
// (workspace-doc/use-doc-preview-guest-tools.ts + browser-guest-annotate-overlays.tsx): the
// annotate palette (Annotate, Grab, Draw) docked over the page, with the notes, toasts and menus
// it owns. The agent hand-off is dropped; notes leave by Copy.
import { useCallback, useEffect, useRef, useState } from 'react'
import { TooltipProvider } from '@/ui/primitives/tooltip'
import { PortalContainerContext } from '@/ui/portal-container'
import { Toaster } from '@/lib/toast'
import { setShortcutLabels } from '@/lib/useShortcutLabel'
import { browserApi } from '@/grab/browser-api'
import { useBrowserGuestAnnotateTools } from '@/annotate/use-browser-guest-annotate-tools'
import { BrowserGuestAnnotateOverlays } from '@/annotate/browser-guest-annotate-overlays'
import { useBrowserPageAnnotateTools } from '@/palette/use-browser-page-annotate-tools'
import { useMarkupMode, type MarkupCaptureContext } from '@/markup/useMarkupMode'
import { deliverMarkupToClipboard } from '@/markup/markup-clipboard-delivery'
import { hydrateBrowserPageAnnotations, onBrowserPageAnnotationsChanged } from '@/store/index'
import {
  sendToBackground,
  type AnnotationsResponse,
  type ElementGrabCommand,
  type ShortcutsResponse
} from '@/lib/messages'

export type AppController = {
  /** Registers the handler for commands relayed by the service worker. */
  onCommand: (handler: (command: ElementGrabCommand) => void) => () => void
}

// Why one fixed id: one picker and one notes list per page. Keying them by the tab id would let
// the id's async arrival look like Orca's "page switched" case and tear down a pick in progress.
const PAGE_ID = 'page'

export function App({ controller }: { controller: AppController }): React.JSX.Element {
  // Hidden by the toolbar icon (or Alt+Shift+E) while the palette is off: notes and badges go too.
  const [visible, setVisible] = useState(true)
  // Radix layers portal here: inside the themed root, but with pointer events re-enabled.
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null)
  const dark = usePrefersDark()
  const containerRef = useRef<HTMLDivElement | null>(null)
  // Draw's canvas takes the pointer over the whole page, so it gets its own layer while it is up.
  const [markupHost, setMarkupHost] = useState<HTMLDivElement | null>(null)

  useStoredPageAnnotations()
  useCommandShortcutLabels()

  const markup = useMarkupMode({
    getCaptureContext: useCallback(
      (): MarkupCaptureContext | null => ({
        source: { kind: 'tab' },
        cssWidth: window.innerWidth,
        cssHeight: window.innerHeight,
        outputScale: window.devicePixelRatio || 1
      }),
      []
    ),
    onDeliver: deliverMarkupToClipboard
  })

  const tools = useBrowserGuestAnnotateTools({
    browserPageId: PAGE_ID,
    worktreeId: PAGE_ID,
    isActive: visible,
    markupIsActive: markup.isActive,
    paletteKeys: true,
    containerRef,
    // The page is the viewport itself, so the page's surface and the overlay container coincide.
    guestSurfaceRef: containerRef,
    // The tool switch below binds the keys (as Orca's doc preview does); binding them here too
    // would answer C and S twice.
    shortcuts: {
      workspaceId: PAGE_ID,
      chromeShortcutScope: visible ? 'focused' : 'inactive',
      bind: false
    }
  })
  const toolSwitch = useBrowserPageAnnotateTools({
    grab: tools.grab,
    grabAnnotations: tools.grabAnnotations,
    markup,
    browserTab: { id: PAGE_ID, loading: false },
    documentGeneration: 0,
    isBlankTab: false,
    isActive: visible,
    workspaceId: PAGE_ID,
    chromeShortcutScope: visible ? 'focused' : 'inactive',
    canPickElements: true,
    toolTargetId: PAGE_ID,
    documentReady: true,
    shortcutsEnabled: visible
  })

  // The badge bridge runs in this document; its reports arrive here instead of the guest console.
  const { handleViewportMessage } = tools.viewportBridge
  useEffect(
    () => browserApi.onAnnotationViewportMessage((message) => handleViewportMessage({ message })),
    [handleViewportMessage]
  )

  // Commands from the toolbar icon and the keyboard shortcuts (relayed by the service worker).
  const commandRef = useRef<(command: ElementGrabCommand) => void>(() => {})
  commandRef.current = (command: ElementGrabCommand): void => {
    if (command === 'toggle') {
      // The icon opens the palette on Grab, and closes it (with the notes list) when it is on.
      if (toolSwitch.activeTool !== null && visible) {
        toolSwitch.exit()
        setVisible(false)
        return
      }
      setVisible(true)
      toolSwitch.selectTool('copy')
      return
    }
    setVisible(true)
    toolSwitch.toggleTool(command === 'grab' ? 'copy' : command === 'annotate' ? 'annotate' : 'draw')
  }
  useEffect(() => controller.onCommand((command) => commandRef.current(command)), [controller])

  // Hiding mid-Draw discards the drawing with an Undo toast, which outlives the palette. Undo
  // brings the drawing back, so the palette (with its canvas, tools and Esc) comes back with it.
  const markupActive = markup.isActive
  useEffect(() => {
    if (markupActive && !visible) {
      setVisible(true)
    }
  }, [markupActive, visible])

  return (
    <PortalContainerContext.Provider value={portalContainer}>
      <TooltipProvider>
        <div
          ref={containerRef}
          className={`element-grab-root pointer-events-none fixed inset-0 ${dark ? 'dark' : ''}`}
        >
          {/* Only with the overlays: a bare full-page layer would swallow every page click. */}
          {visible && markup.isActive ? (
            <div ref={setMarkupHost} className="pointer-events-auto absolute inset-0" />
          ) : null}
          {visible ? (
            <BrowserGuestAnnotateOverlays
              markup={markup}
              grab={tools.grab}
              annotationSend={tools.annotationSend}
              grabAnnotations={tools.grabAnnotations}
              containerRef={containerRef}
              markupPortalContainer={markup.isActive ? markupHost : null}
              guestSurfaceRef={containerRef}
              browserOverlayViewport={tools.browserOverlayViewport}
              worktreeId={PAGE_ID}
              currentUrl={location.href}
              toolSwitch={toolSwitch}
              canPickElements={true}
              showPaletteKeyHints={true}
              isActive={visible}
            />
          ) : null}
          <Toaster />
          {/* Full-viewport so Radix collision handling sees the real bounds; only the layers
              portaled into it take pointer events. */}
          <div
            ref={setPortalContainer}
            className="pointer-events-none fixed inset-0 z-[70] [&>*]:pointer-events-auto"
          />
        </div>
      </TooltipProvider>
    </PortalContainerContext.Provider>
  )
}

/** Notes live in chrome.storage.session under this tab (owned by the service worker), so they
 *  survive reloads and in-tab navigation and go with the tab. */
function useStoredPageAnnotations(): void {
  useEffect(() => {
    let cancelled = false
    void sendToBackground<AnnotationsResponse>({ type: 'element-grab:annotations-get' })
      .then((response) => {
        if (!cancelled && response) {
          hydrateBrowserPageAnnotations(PAGE_ID, response.annotations)
        }
      })
      .catch(() => {})
    const unsubscribe = onBrowserPageAnnotationsChanged((pageId, annotations) => {
      if (pageId === PAGE_ID) {
        void sendToBackground({ type: 'element-grab:annotations-set', annotations }).catch(() => {})
      }
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])
}

/** Only the service worker can read the chrome.commands bindings. */
function useCommandShortcutLabels(): void {
  useEffect(() => {
    void sendToBackground<ShortcutsResponse>({ type: 'element-grab:get-shortcuts' })
      .then((response) =>
        setShortcutLabels({
          'browser.grabElement': response?.grab,
          'browser.annotateElement': response?.annotate,
          'browser.markup': response?.markup
        })
      )
      .catch(() => {})
  }, [])
}

function usePrefersDark(): boolean {
  const [dark, setDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  )
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!query) {
      return
    }
    const onChange = (): void => setDark(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return dark
}
