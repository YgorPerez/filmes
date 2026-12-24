import { RuleTester } from 'vite-plus/lint/plugins-dev'
import { describe, it } from 'vite-plus/test'
import temp from './no-bare-mkdtemp.ts'

RuleTester.describe = describe
RuleTester.it = it

const tester = new RuleTester({
  languageOptions: { parserOptions: { lang: 'ts' } },
})

tester.run('temp/no-bare-mkdtemp', temp.rules['no-bare-mkdtemp'], {
  valid: [
    "import { mkdirSync, rmSync } from 'node:fs'",
    "import { tempFolder } from '../../packages/engine/test/temp-folder.ts'",
    "fs.mkdirSync('x')",
  ],
  invalid: [
    {
      code: "import { mkdtempSync } from 'node:fs'",
      errors: [{ messageId: 'bare' }],
    },
    {
      code: "import { mkdtemp as make } from 'node:fs/promises'",
      errors: [{ messageId: 'bare' }],
    },
    {
      code: "import fs from 'node:fs'\nfs.mkdtempSync('x')",
      errors: [{ messageId: 'bare' }],
    },
  ],
})
