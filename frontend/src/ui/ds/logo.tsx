/** The standalone SVG gets the surrounding theme even in a Storybook frame. */
export function Logo({
  markOnly = false,
  height = 32,
}: {
  markOnly?: boolean
  height?: number
}) {
  return (
    <img
      src={markOnly ? '/brand/mark.svg' : '/brand/finder.svg'}
      alt="Finder"
      width={markOnly ? height : height * 3.5}
      height={height}
      className="scheme-light-dark in-data-[theme=light]:scheme-light in-data-[theme=dark]:scheme-dark"
    />
  )
}
