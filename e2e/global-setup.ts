import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const dist = path.join(root, 'e2e/fixture/dist')
export const orcaDir = path.resolve(process.env.ORCA_DIR ?? path.join(root, '../orca'))

export default async function globalSetup(): Promise<void> {
  execSync('pnpm wxt build', { cwd: root, stdio: 'inherit', env: { ...process.env, WXT_E2E: '1' } })
  // A development React build keeps component names on fibers, like a local dev server would.
  await build({
    entryPoints: [path.join(root, 'e2e/fixture/app.tsx')],
    bundle: true,
    outfile: path.join(dist, 'app.js'),
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
    logLevel: 'warning'
  })
  await buildOrcaParityBundle()
}

/**
 * Bundles Orca's own grab pipeline, straight from an Orca checkout, for the parity test:
 * the guest ARM script (as a string to eval in the page), the main-process payload clamp, and
 * the renderer's text formatter. GrabConfirmationSheet's formatGrabPayloadAsText is an alias of
 * the shared formatSingleGrabPayloadAsText, so that module is bundled directly (the sheet itself
 * holds a React component with app-only imports).
 */
async function buildOrcaParityBundle(): Promise<void> {
  const target = path.join(dist, 'orca-parity.js')
  const sheet = path.join(
    orcaDir,
    'src/renderer/src/components/browser-pane/annotate/grab/GrabConfirmationSheet.tsx'
  )
  if (!existsSync(sheet)) {
    writeFileSync(target, '')
    return
  }
  if (
    !readFileSync(sheet, 'utf8').includes(
      'export const formatGrabPayloadAsText = formatSingleGrabPayloadAsText'
    )
  ) {
    throw new Error(`${sheet} no longer aliases formatSingleGrabPayloadAsText: update the parity bundle`)
  }
  const generated = path.join(root, 'e2e/fixture/dist/generated')
  mkdirSync(generated, { recursive: true })
  const orca = (file: string): string => JSON.stringify(path.join(orcaDir, file))
  writeFileSync(
    path.join(generated, 'entry.ts'),
    [
      `import { GRAB_GUEST_ARM_SCRIPT } from ${orca('src/main/browser/element-grab/grab-guest-script.ts')}`,
      `import { clampGrabPayload } from ${orca('src/main/browser/element-grab/browser-grab-payload.ts')}`,
      `import { formatSingleGrabPayloadAsText } from ${orca('src/shared/browser/annotations/browser-element-clipboard.ts')}`,
      `;(window as any).__orcaParity = { armScript: GRAB_GUEST_ARM_SCRIPT, clampGrabPayload, formatGrabPayloadAsText: formatSingleGrabPayloadAsText }`
    ].join('\n')
  )
  await build({
    entryPoints: [path.join(generated, 'entry.ts')],
    bundle: true,
    outfile: target,
    format: 'iife',
    logLevel: 'warning',
    plugins: [
      {
        // The clamp maps doc-preview URLs to files through main-process grants (node:crypto,
        // node:path). The parity pages are never doc previews (no documentUrl is passed), where
        // it answers null, so a stub with that answer keeps the bundle browser-only.
        name: 'orca-doc-preview-stub',
        setup(b) {
          b.onResolve({ filter: /\/doc-preview-grant-registry$/ }, () => ({
            path: 'doc-preview-grant-registry',
            namespace: 'orca-stub'
          }))
          b.onLoad({ filter: /.*/, namespace: 'orca-stub' }, () => ({
            contents: 'export function resolveDocPreviewUrlFilePath() { return null }',
            loader: 'js'
          }))
        }
      }
    ]
  })
}
