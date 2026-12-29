import { realpathSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import licences from './build/licences'
import serviceWorker from './build/service-worker'

// The policy in index.html allows no inline script and no inline style, which
// is what the app needs and what ships. Vite's development server works through
// both, so there, and only there, the policy is left out. The one that counts
// is the header the server sends: see CSP in server/main.py.
function policyOnlyInTheBuild(): Plugin {
  return {
    name: 'domus-policy',
    apply: 'serve',
    transformIndexHtml: (html) =>
      html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''),
  }
}

// Windows opens the same folder as c: and as C:, and a module reached both ways
// is bundled twice. The engine keeps its state in its modules, so the app would
// run with two copies of it: a sync in one, the screen listening to the other.
// The root below is spelled as the disk spells it, which prevents that; this
// stops the build if it ever happens some other way.
function oneCopyOfEachModule(): Plugin {
  return {
    name: 'domus-one-copy',
    apply: 'build',
    buildEnd() {
      const seen = new Map<string, string>()
      for (const id of this.getModuleIds()) {
        const twin = seen.get(id.toLowerCase())
        if (twin) this.error(`the same module twice: ${twin} and ${id}`)
        seen.set(id.toLowerCase(), id)
      }
    },
  }
}

export default defineConfig({
  root: realpathSync.native(import.meta.dirname),
  plugins: [react(), tailwindcss(), policyOnlyInTheBuild(), oneCopyOfEachModule(), licences(), serviceWorker()],
  server: { port: 5173 },
  build: {
    // Committed to git: a household runs the server with Python alone.
    outDir: '../webapp',
    emptyOutDir: true,
    // It would be an inline script, and the policy would refuse it.
    modulePreload: { polyfill: false },
    // A data: address inside the stylesheet would be refused too.
    assetsInlineLimit: 0,
  },
})
