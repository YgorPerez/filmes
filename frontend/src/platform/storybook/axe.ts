// The axe check a story opts into with `parameters: { axe: true }` (#611):
// after the story runs, axe-core looks at the page in the light theme and
// then in the dark one (`data-theme` on the root, as the MCP Apps view sets
// it), and each WCAG A/AA violation fails the story.
import axe from 'axe-core'

/** The page-level rules a story, which is not a page, does not answer. */
const NOT_A_PAGE = { 'html-has-lang': { enabled: false } }

/** Each violation as "rule: target", in one theme. */
async function violations(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme
  const results = await axe.run(document.body, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    rules: NOT_A_PAGE,
  })
  return results.violations.flatMap((violation) =>
    violation.nodes.map(
      (node) => `${theme} ${violation.id}: ${node.target.join(' ')}`,
    ),
  )
}

/** The violations in both themes; the root goes back to no theme. The
 * colors change with no transition while axe looks: a control that fades
 * its color (the segment, `--duration-state`) would otherwise be read
 * halfway from one theme to the other (#1239). */
export async function axeBothThemes() {
  const still = document.createElement('style')
  still.textContent = '*, *::before, *::after { transition: none !important; }'
  document.head.append(still)
  try {
    return [...(await violations('light')), ...(await violations('dark'))]
  } finally {
    delete document.documentElement.dataset.theme
    still.remove()
  }
}
