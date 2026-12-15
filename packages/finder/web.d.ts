// The web adapter only needs the DOM factory. @types/react-native-web
// installs a second (non-TV) React Native in the same workspace.
declare module 'react-native-web' {
  export const unstable_createElement: typeof import('react').createElement
}
