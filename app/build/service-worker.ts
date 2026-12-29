// Writes webapp/sw.js at the end of a build: the template next to this file,
// with the list of everything the build produced and a name derived from it.
//
// Both used to be kept by hand, and both were forgotten more than once. A file
// missing from the list leaves the app blank offline; a name that did not move
// never reaches a phone. Vite puts a hash in the name of every file it emits,
// so a list written by hand could not work any more anyway.

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'

const TEMPLATE = join(import.meta.dirname, 'sw.js')

function filesUnder(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return filesUnder(full, root)
    return `/${relative(root, full).split(sep).join('/')}`
  })
}

function replaceOnce(text: string, from: string, to: string) {
  if (text.split(from).length !== 2) {
    throw new Error(`service-worker: expected one "${from}" in build/sw.js`)
  }
  return text.replace(from, () => to)
}

export default function serviceWorker(): Plugin {
  let outDir = ''
  return {
    name: 'domus-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    // After every file is on disk, the ones copied from public/ included.
    closeBundle() {
      // Sorted by code unit, not by the language of the machine, so that the
      // same sources give the same file everywhere.
      const files = filesUnder(outDir).filter((path) => path !== '/sw.js').sort()
      const template = readFileSync(TEMPLATE, 'utf8')

      const hash = createHash('sha256').update(template)
      for (const path of files) {
        hash.update(`\0${path}\0`).update(readFileSync(join(outDir, path)))
      }
      const list = ['/', ...files].map((path) => `  '${path}',\n`).join('')

      let source = replaceOnce(template, "'domus-dev'",
        `'domus-${hash.digest('hex').slice(0, 12)}'`)
      source = replaceOnce(source, 'const SHELL = [];', `const SHELL = [\n${list}];`)
      writeFileSync(join(outDir, 'sw.js'), source)
    },
  }
}
