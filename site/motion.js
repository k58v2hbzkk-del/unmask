// Unmask · page motion: glitch logo intro, staggered letters, drop / fade-in-scale on view, tilted card deck.
(() => {
  const tiles = [
    { tg: 'Early buyer · 42x', c: '#E5262E', b: '$9.4K sold', p: 'average buy $0.00011, price now $0.0046' },
    { vt: 1, b: 'Of the selling in the last 38 minutes: 61% from early buyers taking profit.', bar: [61, 18, 21] },
    { tg: 'Linked wallets', c: '#8B5CF6', b: '5 wallets', p: 'all first funded by the same address, 3 hours ago' },
    { tg: 'Whale', c: '#F2F2F4', dark: 1, b: '3.4% of supply', p: 'sold $5.2K in two trades' },
    { tg: 'Bot', c: '#3A3A42', b: '14 buys · 13 sells', p: 'trades both sides all day, kept out of the people count' },
    { tg: 'Fresh wallet', c: '#E9A23B', b: '2 hours old', p: 'first transaction today, sold $2.5K' },
    { vt: 1, b: 'No group stands out among the sellers in the last 2 hours.', bar: [20, 30, 50] },
    { tg: 'Selling at a loss', c: '#2E8B57', b: '−38%', p: 'bought above today’s price, getting out' },
    { tg: 'Router', c: '#2A2A30', b: '96 of 300 trades', p: 'infrastructure, not one person' },
  ]
  const html = (t) => t.vt
    ? `<div class="tile vt"><span class="tg" style="background:#E5262E">Verdict</span><b>${t.b}</b><div class="bar">${t.bar.map((v, i) => `<i style="flex:${v};background:${['#E5262E', '#8B5CF6', '#3A3A42'][i]}"></i>`).join('')}</div></div>`
    : `<div class="tile"><span class="tg" style="background:${t.c};${t.dark ? 'color:#000' : ''}">${t.tg}</span><b>${t.b}</b><p>${t.p}</p></div>`
  const deck = document.getElementById('deck')
  if (deck) {
    const lane = (off) => { const row = [...tiles.slice(off), ...tiles.slice(0, off)].map(html).join(''); return `<div class="lane">${row}${row}</div>` }
    deck.innerHTML = lane(0) + lane(3) + lane(6)
    addEventListener('scroll', () => deck.style.setProperty('--sy', `${-scrollY * 0.35}px`), { passive: true })
  }
  // split headings into letters for the stagger
  document.querySelectorAll('.stagger').forEach((el) => {
    const words = el.textContent.split(' ')
    let i = 0
    el.innerHTML = words.map((w) => `<span style="display:inline-block;white-space:nowrap">${[...w].map((ch) => `<span class="ch" style="transition-delay:${(i++) * 28}ms">${ch}</span>`).join('')}</span>`).join(' ')
  })
  const show = (el) => el.classList.add('in')
  // intro: glitch the logo, then open the page and play the hero
  const intro = document.getElementById('intro')
  const start = () => {
    intro?.classList.add('done')
    document.querySelectorAll('.hero .stagger, .hero .drop').forEach((el, k) => setTimeout(() => show(el), 150 + k * 140))
  }
  const seen = sessionStorage.getItem('um-intro')
  if (seen || matchMedia('(prefers-reduced-motion: reduce)').matches) { intro?.classList.add('done'); start() }
  else { setTimeout(start, 1300); try { sessionStorage.setItem('um-intro', '1') } catch {} }
  // reveal on view
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { show(e.target); io.unobserve(e.target) } }), { threshold: 0.2 })
  document.querySelectorAll('[data-on="view"]').forEach((el) => io.observe(el))
  // zoom-out reveal for each new result
  window.zoomReveal = () => { const z = document.getElementById('zoom'); z.classList.remove('go'); void z.offsetWidth; z.classList.add('go') }
})()
