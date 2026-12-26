import {
  FLAG_SIZE,
  flagPaths,
  type LanguageMark as Mark,
} from '@filmes/finder/language-flags'

// A language as its code, with the flag before it when it has one (#3645). The drawings are the app's too:
// packages/finder/language-flags.json. No emoji: Windows shows a flag emoji as two letters.

/** The code always says the language, so the drawing is hidden from a screen reader; who shows the mark also names the
 * language in words. `unsure` fades it and adds "?". */
export function LanguageMark({
  mark: { code, flag },
  unsure = false,
}: {
  mark: Mark
  unsure?: boolean
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap ${unsure ? 'text-fg-2' : ''}`}
    >
      {flag && (
        <svg
          aria-hidden
          data-flag={flag}
          viewBox={`0 0 ${FLAG_SIZE.width} ${FLAG_SIZE.height}`}
          className={`h-3.5 w-auto shrink-0 rounded-[2px] ${unsure ? 'opacity-50' : ''}`}
        >
          {flagPaths(flag).map(({ fill, d }) => (
            <path key={d} fill={fill} d={d} />
          ))}
        </svg>
      )}
      {code}
      {unsure && '?'}
    </span>
  )
}
