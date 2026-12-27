import { useBrokenImage } from './use-broken-image'

// A studio as its logo (#4524), or its name where there is none or it does not come. A logo may be black, white or any
// colour, so it stands on a light plate, the same in both themes, with a thin dark edge that holds the light ones. The
// app's is `packages/finder/studio-logo.tsx`.

const EDGE = 'drop-shadow(0 0 0.7px var(--color-logo-edge))'

export function StudioLogo({ name, logo }: { name: string; logo?: string }) {
  return (
    <Tile
      // Another logo is another try.
      key={logo}
      name={name}
      logo={logo}
    />
  )
}

function Tile({ name, logo }: { name: string; logo: string | undefined }) {
  const { broken, image, onError } = useBrokenImage()
  if (!logo || broken)
    return (
      <span className="flex min-h-14 w-full items-center justify-center rounded-md border border-line bg-sunken p-2 text-center text-control-s leading-tight wrap-anywhere">
        {name}
      </span>
    )
  return (
    <span className="flex min-h-14 w-full items-center justify-center rounded-md border border-line bg-logo-plate px-2.5 py-2">
      <img
        ref={image}
        src={logo}
        alt={name}
        loading="lazy"
        decoding="async"
        onError={onError}
        style={{ filter: `${EDGE} ${EDGE}` }}
        className="h-9 w-full object-contain"
      />
    </span>
  )
}
