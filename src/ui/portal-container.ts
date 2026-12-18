// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): src/renderer/src/components/ui/portal-container-context.ts.
import { createContext, useContext } from 'react'

// Radix portals default to document.body, which sits outside the extension's shadow root and
// therefore outside its styles. App provides the shadow-root container here; every primitive
// portals into it unless a caller passes its own `portalContainer`.
export const PortalContainerContext = createContext<HTMLElement | null | undefined>(undefined)

/** An explicit `portalContainer` (including null) wins over the inherited container. */
export function usePortalContainer(portalContainer?: HTMLElement | null) {
  const inheritedContainer = useContext(PortalContainerContext)
  return portalContainer === undefined ? inheritedContainer : portalContainer
}
