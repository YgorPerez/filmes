import { describe, expect, it } from 'vite-plus/test'
import { localImports } from './shadcn.ts'

describe('localImports', () => {
  it("points the registry's cn and its own components at this folder", () => {
    const generated = [
      'import { cn } from "cn"',
      'import { Button } from "#/ui/shadcn/button.tsx"',
      'import { Label } from "#/ui/shadcn/label"',
      'import { Dialog } from "@base-ui/react/dialog"',
    ].join('\n')
    expect(localImports(generated)).toBe(
      [
        "import { cn } from './utils'",
        "import { Button } from './button'",
        "import { Label } from './label'",
        'import { Dialog } from "@base-ui/react/dialog"',
      ].join('\n'),
    )
  })
})
