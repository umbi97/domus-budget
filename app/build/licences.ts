// The build carries code and fonts written by others, and their licences ask
// for the notice to travel with them. Minifying strips it from the code, so it
// goes into a file of its own, next to what it covers.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const SHIPPED = [
  'react',
  'react-dom',
  'scheduler',
  'tailwindcss',
  '@fontsource-variable/archivo',
  '@fontsource/martian-mono',
]

export default function licences(): Plugin {
  let modules = ''
  return {
    name: 'domus-licences',
    apply: 'build',
    configResolved(config) {
      modules = join(config.root, 'node_modules')
    },
    generateBundle() {
      const notices = SHIPPED.map((name) => {
        const text = readFileSync(join(modules, name, 'LICENSE'), 'utf8')
        return `${name}\n${'='.repeat(name.length)}\n\n${text.replace(/\r\n/g, '\n').trim()}\n`
      })
      this.emitFile({
        type: 'asset',
        fileName: 'licences.txt',
        source: `The interface of DOMUS includes the following.\n\n${notices.join('\n\n')}`,
      })
    },
  }
}
