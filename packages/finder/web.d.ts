// The web adapter only needs focus management. @types/react-native-web
// installs a second (non-TV) React Native in the same workspace.
declare module 'react-native-web' {
  export const UIManager: { focus(node: HTMLElement): void }
}
