import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { piecesWithoutStory } from './stories.ts'

let root: string | undefined

/** A fake `frontend/`, with the given files. */
function frontend(files: Record<string, string>) {
  root = mkdtempSync(join(tmpdir(), 'stories-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = undefined
})

describe('piecesWithoutStory', () => {
  it('fails the piece no story imports', () => {
    expect(
      piecesWithoutStory(
        frontend({
          'src/ui/page.tsx': '',
          'src/ui/page.stories.tsx': "import { Badge } from './ds/badge'",
          'src/ui/ds/badge.tsx': 'export const Badge = () => null',
          'src/ui/ds/button.tsx': 'export const Button = () => null',
          'src/ui/ds/button.stories.tsx': "import { Button } from './button'",
        }),
      ),
    ).toEqual(['src/ui/ds/badge.tsx'])
  })

  it('the story may live in another file and import through the `#/` alias', () => {
    expect(
      piecesWithoutStory(
        frontend({
          'src/ui/ds/guide.tsx': '',
          'src/ui/ds/section.tsx': '',
          'src/ui/ds/shadcn/button.tsx': '',
          'src/ui/ds/shelf.stories.tsx': [
            "import { Guide } from '#/ui/ds/guide'",
            "import { Section } from '#/ui/ds/section.tsx'",
          ].join('\n'),
          'src/ui/ds/controls.stories.tsx':
            "import { Button } from '#/ui/ds/shadcn/button'",
        }),
      ),
    ).toEqual([])
  })

  it('a piece only a test or another piece imports still fails', () => {
    expect(
      piecesWithoutStory(
        frontend({
          'src/ui/ds/a.tsx': "import { B } from './b'",
          'src/ui/ds/b.tsx': '',
          'src/ui/ds/b.test.tsx': "import { B } from './b'",
          'src/ui/ds/a.stories.tsx': "import { A } from './a'",
        }),
      ),
    ).toEqual(['src/ui/ds/b.tsx'])
  })
})

describe('piecesWithoutStory, on what needs no story', () => {
  it('what is not a piece (the `.ts`, the `.css`, the story, the test) needs no story', () => {
    expect(
      piecesWithoutStory(
        frontend({
          'src/ui/ds/brand.ts': '',
          'src/ui/ds/tokens.css': '',
          'src/ui/ds/x.test.tsx': '',
          'src/ui/ds/x.stories.tsx': '',
        }),
      ),
    ).toEqual([])
  })

  it('a type-only import does not count as a story', () => {
    expect(
      piecesWithoutStory(
        frontend({
          'src/ui/ds/a.tsx': '',
          'src/ui/ds/a.stories.tsx': "import type { A } from './a'",
        }),
      ),
    ).toEqual(['src/ui/ds/a.tsx'])
  })

  it('in the repository, every `src/ui/ds/` piece has a story', () => {
    expect(piecesWithoutStory()).toEqual([])
  })
})
