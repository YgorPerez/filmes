import type { MouseEvent } from 'react'
import type { SheetSize } from './sheet'

// Shared by the Base UI sheet and the native card dialog. Keep the card's
// first press independent of the other overlays.
/** The dialog's own place and size, by `size`. */
const PLACE: Record<SheetSize, string> = {
  page: 'm-0 h-dvh max-h-none w-full max-w-none',
  auto: 'mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-[560px] rounded-t-lg min-[900px]:my-auto min-[900px]:rounded-lg',
  tall: 'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:m-0 min-[900px]:ml-auto min-[900px]:h-dvh min-[900px]:w-[440px] min-[900px]:rounded-none min-[900px]:border-l min-[900px]:border-line',
  full: 'm-0 h-dvh max-h-none w-full max-w-none min-[900px]:ml-auto min-[900px]:w-[440px] min-[900px]:border-l min-[900px]:border-line',
  center:
    'mx-auto mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg min-[900px]:my-auto min-[900px]:h-[min(85dvh,720px)] min-[900px]:w-[640px] min-[900px]:rounded-lg',
}

export function sheetSurface(size: SheetSize, close: () => void) {
  return {
    'data-slot': 'sheet-content',
    'data-size': size,
    className: `ds-sheet overflow-clip bg-raised p-0 font-ui text-fg focus-visible:outline-none ${PLACE[size]}`,
    // A click on the backdrop targets the dialog itself, outside the frame.
    onClick(event: MouseEvent<HTMLElement>) {
      if (event.target === event.currentTarget) close()
    },
  }
}
