// The Oxlint `temp` plugin (#2682).
//
// `no-bare-mkdtemp`: `mkdtemp` makes a folder and nothing removes it. The
// tests' folders filled a machine's `/tmp`, so a test takes its folder from
// `tempFolder` (`packages/engine/test/temp-folder.ts`), which removes it when
// the test ends. A script that removes its own in a `finally` is listed in
// the root `vite.config.ts`.

import { definePlugin, defineRule } from 'vite-plus/lint/plugins'

const MKDTEMP = /^mkdtemp/

const noBareMkdtemp = defineRule({
  meta: {
    type: 'problem',
    docs: { description: 'A temporary folder removes itself.' },
    messages: {
      bare: 'Nothing removes this folder: in a test, use `tempFolder` of packages/engine/test/temp-folder.ts; in a script, remove it in a `finally` and list the file in vite.config.ts.',
    },
    schema: [],
  },
  create(context) {
    return {
      ImportSpecifier(node) {
        const { imported } = node
        const name =
          imported.type === 'Identifier' ? imported.name : imported.value
        if (MKDTEMP.test(name)) context.report({ node, messageId: 'bare' })
      },
      // `fs.mkdtempSync(…)`, of a default or a namespace import.
      MemberExpression(node) {
        if (
          node.property.type === 'Identifier' &&
          MKDTEMP.test(node.property.name)
        )
          context.report({ node, messageId: 'bare' })
      },
    }
  },
})

export default definePlugin({
  meta: { name: 'temp' },
  rules: { 'no-bare-mkdtemp': noBareMkdtemp },
})
