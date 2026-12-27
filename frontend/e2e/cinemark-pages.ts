// Synthetic public page. All requests, including the partner redirect, stay offline.
const icon = (shape: string) => '<svg viewBox="0 0 20 20">' + shape + '</svg>'
const free = icon('<rect width="20" height="20" rx="3.4" fill="white"/>')
const dBox = icon('<path fill="white" d="M2 2h16v16H2Z"/>')
const occupied = icon('<path fill="gray" d="M0 0h20v20H0Z"/>')
const special = icon(
  '<rect width="20" height="20" rx="3.4" fill="white"/><circle cx="10" cy="10" r="4"/>',
)

function row(name: string, places: string) {
  const cells = Array.from(places, (seat) => {
    if (seat === 'd') return '<div>' + dBox + '</div>'
    if (seat === 'b')
      return '<div data-number="9">' + dBox.replace('white', 'gray') + '</div>'
    if (seat === 'a') return '<div data-number="8">' + special + '</div>'
    if (seat === 'D') return '<div data-number="4">' + dBox + '</div>'
    if (seat === 'E') return '<div data-number="7">' + dBox + '</div>'
    if (seat === '.') return '<div></div>'
    if (seat === 'x') return '<div>' + occupied + '</div>'
    if (seat === 's') return '<div>' + special + '</div>'
    return '<div data-number="' + seat + '">' + free + '</div>'
  })
  return (
    '<div class="row">' +
    cells.join('') +
    '<div><div><p>' +
    name +
    '</p></div></div></div>'
  )
}

export function renderedMap(changed: boolean) {
  return `<!doctype html><style>
 body{background:#222;color:white}p{margin:0}
 svg,.row>div{width:20px;height:20px}
 .row{display:flex;gap:8px;height:26px}
 main{width:216px}
 </style>
 <div><p>Show numbers</p><label><input type="checkbox"></label></div>
 <main><div id="grid">
 ${row('H', changed ? 'dd.bads' : 'DE.bads')}
 ${row('G', changed ? '12.xxsx' : '12.76sx')}
 ${row('A', '1234567')}
 </div><div><p>Screen</p></div></main>
 <div><p>Available</p>${free}</div><div><p>Unavailable</p>${occupied}</div>
 <div><div><p>D-BOX</p></div>${dBox}</div>
 <section>
 <div><h2>FILME</h2><div><div><p>Órbita de Vidro</p><p>2D - Legendado</p></div></div></div>
 <div><h2>CINEMA, DIA E HORÁRIO</h2><p>Cinemark Internacional Shopping</p><p>Sala 2</p><p>Hoje - 17h20</p></div>
 </section>
 <script>
 // Shortly after midnight UTC is still the previous evening in São Paulo.
 if(new Date('2026-11-21T01:00:00Z').getDate()!==20)document.querySelector('section').remove()
 document.querySelector('#grid').onclick=()=>document.body.remove()
 document.querySelector('input').onchange=()=>{
 for(const cell of document.querySelectorAll('[data-number]'))cell.innerHTML='<p>'+cell.dataset.number+'</p>'
 }
 </script>`
}

export function offlinePage(url: URL, html: string) {
  if (url.pathname.startsWith('/partner/'))
    return Response.redirect(
      url.origin +
        '/filme/orbita-de-vidro/assentos?sessionId=' +
        url.pathname.split('/').at(-1),
      302,
    )
  if (url.pathname === '/filme/orbita-de-vidro/assentos')
    return new Response(html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })
  throw new Error('Unexpected page')
}
