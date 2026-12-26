// `/meu-gosto/audio`, where Reprodução was before #2044: bookmarks, a
// keeper's links and the app's link to the PIN. The browser carries the `#`
// over, and Reprodução sends `#pin` on to Editar perfil (#2961). Answered here,
// the old address costs the client's route tree nothing.
export default (event: { url: URL }) =>
  new Response(null, {
    status: 302,
    headers: { location: '/reproducao' + event.url.search },
  })
