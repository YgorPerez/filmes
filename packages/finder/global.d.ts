// global.css (#2150): Metro hands it to uniwind, and it exports nothing.
declare module '*.css'

// The stories (#2722): Vite hands a stylesheet over as text and a file as
// its address. Metro never reads a story.
declare module '*.css?inline' {
  const css: string
  export default css
}
declare module '*?url' {
  const url: string
  export default url
}

// The stories draw one of the site's icons into an image (story-react-native.tsx).
declare module 'react-dom/server' {
  export function renderToStaticMarkup(node: import('react').ReactNode): string
}
