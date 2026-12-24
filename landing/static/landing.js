/* The Mirro landing page. Everything on it is a small board, so one Surface class drives most of it. */
gsap.registerPlugin(ScrollTrigger, Draggable, InertiaPlugin, SplitText, DrawSVGPlugin)

const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const SVG = 'http://www.w3.org/2000/svg'
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const touch = matchMedia('(pointer: coarse)').matches
const rand = gsap.utils.random, clamp = gsap.utils.clamp
if (calm) gsap.globalTimeline.timeScale(1000) // results still land, nothing travels

function el(tag, cls, html, parent) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html != null) e.innerHTML = html
  parent?.append(e)
  return e
}
const svg = (tag, attrs, parent) => {
  const e = document.createElementNS(SVG, tag)
  for (const k in attrs) e.setAttribute(k, attrs[k])
  parent?.append(e)
  return e
}

/* ---------- a surface: objects, connectors that follow, dragging, keyboard ---------- */
class Surface {
  constructor(root, opts = {}) {
    this.root = root; this.opts = opts; this.items = new Map(); this.links = []
    this.svg = svg('svg', { class: 'links' }); root.prepend(this.svg)
    this.route = this.route.bind(this)
    new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting
      gsap.ticker[e.isIntersecting ? 'add' : 'remove'](this.route)
    }).observe(root)
  }
  add(id, { cls = 'note', x, y, w, h, text = '', rot = 0, drag = true }) {
    const node = el('div', `obj ${cls}`, '', this.root)
    const label = el('span', '', '', node); label.textContent = text
    node.style.width = w + 'px'; node.style.height = h + 'px'
    gsap.set(node, { x, y, rotation: rot })
    const it = { id, node, label, w, h }
    this.items.set(id, it)
    if (drag) this.drag(it)
    return it
  }
  drag(it) {
    const s = this
    it.drag = Draggable.create(it.node, {
      type: 'x,y', bounds: s.root, inertia: !calm, edgeResistance: .8, minimumMovement: 4, zIndexBoost: true,
      onPress() { it.held = true
        this.vars.inertia = false; gsap.killTweensOf(it.node, 'x,y,rotation'); gsap.to(it.node, { scale: 1.06, rotation: 0, duration: .15 }) },
      onRelease() { it.held = false; gsap.to(it.node, { scale: 1, duration: .25, ease: 'back.out(3)' }) },
      // only a real drag may throw: tapping a gliding note within one frame would otherwise throw it to 0,0
      onDragStart() { this.vars.inertia = !calm; s.opts.start?.(it) },
      onDrag() { s.opts.move?.(it, false) }, onThrowUpdate() { s.opts.move?.(it, false) },
      onDragEnd() { s.opts.move?.(it, !this.isThrowing) }, onThrowComplete() { s.opts.move?.(it, true) },
      onClick() { s.opts.click?.(it) },
    })[0]
    it.node.tabIndex = 0
    it.node.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!d || e.target !== it.node) return
      e.preventDefault()
      const n = e.shiftKey ? 64 : 8, p = s.pos(it)
      gsap.set(it.node, { x: clamp(0, s.root.clientWidth - it.w, p.x + d[0] * n), y: clamp(0, s.root.clientHeight - it.h, p.y + d[1] * n) })
      it.drag.update(); s.opts.start?.(it); s.opts.move?.(it, true)
    })
  }
  remove(id) { const it = this.items.get(id); it?.drag?.kill(); it?.node.remove(); this.items.delete(id) }
  pos(it) { return { x: +gsap.getProperty(it.node, 'x'), y: +gsap.getProperty(it.node, 'y') } }
  link(a, b, text) {
    const l = { a, b, path: svg('path', { 'marker-end': 'url(#arrow)' }, this.svg) }
    if (text) { l.text = svg('text', {}, this.svg); l.text.textContent = text }
    this.links.push(l); return l
  }
  route() {
    for (const l of this.links) {
      const a = this.items.get(l.a), b = this.items.get(l.b)
      if (!a || !b) continue
      const p = elbow({ ...this.pos(a), w: a.w, h: a.h }, { ...this.pos(b), w: b.w, h: b.h })
      if (l.d === p.d) continue
      l.path.setAttribute('d', l.d = p.d)
      l.text?.setAttribute('x', p.mx); l.text?.setAttribute('y', p.my + 4)
    }
  }
  clear() { [...this.items.keys()].forEach(k => this.remove(k)); this.links = []; this.svg.replaceChildren() }
}

/* An elbow with round corners between the two sides that face each other. */
function elbow(a, b) {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2
  const gapX = Math.abs(bx - ax) - (a.w + b.w) / 2, gapY = Math.abs(by - ay) - (a.h + b.h) / 2
  let pts
  if (gapX >= gapY) {
    const s = Math.sign(bx - ax) || 1, x1 = ax + s * a.w / 2, x2 = bx - s * b.w / 2, m = (x1 + x2) / 2
    pts = [[x1, ay], [m, ay], [m, by], [x2, by]]
  } else {
    const s = Math.sign(by - ay) || 1, y1 = ay + s * a.h / 2, y2 = by - s * b.h / 2, m = (y1 + y2) / 2
    pts = [[ax, y1], [ax, m], [bx, m], [bx, y2]]
  }
  let d = `M${pts[0]}`
  for (let i = 1; i < 3; i++) {
    const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]]
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]), r = Math.min(9, l1 / 2, l2 / 2)
    if (r < .5) { d += `L${c}`; continue }
    d += `L${c[0] + (p[0] - c[0]) / l1 * r},${c[1] + (p[1] - c[1]) / l1 * r}Q${c} ${c[0] + (n[0] - c[0]) / l2 * r},${c[1] + (n[1] - c[1]) / l2 * r}`
  }
  return { d: d + `L${pts[3]}`, mx: (pts[1][0] + pts[2][0]) / 2, my: (pts[1][1] + pts[2][1]) / 2 }
}

/* A teammate's cursor. */
const COLOURS = { Ben: '#2348D6', Meera: '#171A21', Tom: '#565E6C', Lena: '#1A37A8', Ana: 'yellow' }
function cursor(root, name, x, y) {
  const c = el('div', 'cursor' + (COLOURS[name] === 'yellow' ? ' yellow' : ''), `<svg viewBox="0 0 17 21"><path fill="currentColor" stroke="#fff" stroke-width="1.500" stroke-linejoin="round" d="M1.500 1.500v16l4.300-4 7.700-.3z"/></svg><b><span>${name}</span></b>`, root)
  c.setAttribute('aria-hidden', 'true')
  if (COLOURS[name] !== 'yellow') c.style.color = COLOURS[name]
  gsap.set(c, { x, y })
  return c
}
const wait = s => new Promise(r => gsap.delayedCall(s, r))
const to = (t, v) => new Promise(r => gsap.to(t, { ...v, onComplete: r, onInterrupt: r }))

/* ---------- 1. hero ---------- */
const hero = (() => {
  const root = $('#hero-surface'), bar = $('#hero-facil')
  const TEXTS = ['CI takes 40 minutes', 'Specs change mid sprint', 'Flaky login test', 'Freeze specs on Monday', 'Cache the install step', 'No owner for docs', 'Staging is often broken']
  const THEMES = [['Slow and unstable tooling', [0, 2, 4, 6]], ['Unclear scope', [1, 3, 5]]]
  // where the notes lie before anyone tidies, as shares of the free area
  const MESS = [[.02, .13, -5], [.40, .02, 4], [.74, .20, -3], [.13, .50, 6], [.50, .36, -7], [.80, .60, 5], [.40, .72, -2]]
  let n, area, frames = [], before = null, extra = 0
  const s = new Surface(root, { move() { userAt = Date.now() }, start() { userAt = Date.now() } })
  let userAt = 0

  function measure() {
    const W = root.clientWidth, H = root.clientHeight, wide = innerWidth >= 900
    const x = wide ? W * .54 : 20, w = wide ? W - x - Math.max(24, W * .05) : W - 40
    const cols = wide ? 2 : 3
    n = wide ? Math.min(132, (w - 24 - 2 * 40) / 4) : Math.min(112, (w - 52) / 3)
    area = { x, y: wide ? 30 : 34, w, h: H - (wide ? 170 : 40), cols, wide }
  }
  measure()
  const messAt = i => ({ x: area.x + MESS[i][0] * (area.w - n * .9), y: area.y + MESS[i][1] * (area.h - n * .8), rotation: MESS[i][2] })
  TEXTS.forEach((text, i) => {
    const p = messAt(i)
    const it = s.add('n' + i, { x: p.x, y: p.y, rot: p.rotation, w: n, h: n * .86, text })
    it.node.style.fontSize = clamp(11.5, 15, n / 8.6) + 'px'
  })

  // paper falls onto the wall
  gsap.from(TEXTS.map((_, i) => s.items.get('n' + i).node), {
    y: '-=' + (innerHeight * .9), rotation: () => rand(-50, 50), duration: 1.15, ease: 'bounce.out', stagger: { each: .09, from: 'random' }, delay: .25,
  })

  function slot(t, k) { // place k of theme t
    const pad = 14, gap = 12, h = n * .86, fw = area.cols * n + (area.cols - 1) * gap + pad * 2
    const rows = Math.ceil(4 / area.cols), fh = rows * h + (rows - 1) * gap + pad * 2
    const total = area.wide ? fh : 2 * fh + 40
    const fx = area.wide ? area.x + t * (fw + 22) : area.x + (area.w - fw) / 2
    const fy = area.y + Math.max(0, (area.h - total) / 2) + 14 + (area.wide ? 0 : t * (fh + 40))
    return { fx, fy, fw, fh, x: fx + pad + (k % area.cols) * (n + gap), y: fy + pad + Math.floor(k / area.cols) * (h + gap) }
  }
  function cluster() {
    before = new Map([...s.items].map(([id, it]) => [id, { ...s.pos(it), rotation: gsap.getProperty(it.node, 'rotation') }]))
    THEMES.forEach(([title, ids], t) => {
      const a = slot(t, 0), f = el('div', 'frame', `<b>${title}</b>`)
      s.svg.after(f); frames.push(f)
      gsap.set(f, { x: a.fx, y: a.fy, width: a.fw, height: a.fh })
      gsap.from(f, { autoAlpha: 0, scale: .92, duration: .5, delay: .25 + t * .12, ease: 'power3.out' })
      ids.forEach((i, k) => { const p = slot(t, k); gsap.to(s.items.get('n' + i).node, { x: p.x, y: p.y, rotation: 0, duration: .8, ease: 'expo.out', delay: .05 * i }) })
    })
    say('7 notes in 2 themes', 'Synced to everyone. One step takes it back', 'Undo')
  }
  function undo() {
    frames.forEach(f => gsap.to(f, { autoAlpha: 0, duration: .25, onComplete: () => f.remove() })); frames = []
    before.forEach((p, id) => { const it = s.items.get(id); it && gsap.to(it.node, { ...p, duration: .7, ease: 'expo.out' }) })
    before = null
    say('Back where people left them', 'Undo works for everyone, not only who asked', 'Cluster notes')
  }
  function say(b, small, btn) {
    const span = $('span', bar)
    gsap.to(span, { autoAlpha: 0, y: -6, duration: .12, onComplete() { $('b', span).textContent = b; $('small', span).textContent = small; $('button', bar).textContent = btn; gsap.fromTo(span, { y: 6 }, { autoAlpha: 1, y: 0, duration: .2 }) } })
  }
  $('button', bar).onclick = () => { userAt = Date.now(); before ? undo() : cluster() }
  gsap.from(bar, { y: 60, autoAlpha: 0, duration: .7, delay: 1.4, ease: 'expo.out' })

  root.addEventListener('dblclick', e => {
    const hit = e.target.closest('.obj'), r = root.getBoundingClientRect()
    if (hit) return write([...s.items.values()].find(i => i.node === hit))
    const it = s.add('x' + extra++, { cls: 'note ' + ['', 'soft', 'mist', 'white'][extra % 4], x: e.clientX - r.left - n / 2, y: e.clientY - r.top - n * .43, w: n, h: n * .86, text: '' })
    gsap.from(it.node, { scale: 0, rotation: -20, duration: .4, ease: 'back.out(2)' })
    $('#hero-hint').textContent = 'That is how most notes are made'
    write(it)
  })
  function write(it) {
    const l = it.label
    it.drag.disable(); it.node.classList.add('editing')
    l.contentEditable = 'plaintext-only'; l.focus(); getSelection().selectAllChildren(l)
    const done = () => {
      l.contentEditable = 'false'; it.node.classList.remove('editing'); it.drag.enable()
      l.textContent = l.textContent.slice(0, 90)
      if (!l.textContent.trim()) s.remove(it.id)
    }
    l.addEventListener('blur', done, { once: true })
    l.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); l.blur() } }
  }

  // Ben and Meera are here too. They never grab what you are holding.
  async function teammate(name, start) {
    const c = cursor(root, name, area.x + area.w * rand(.2, .9), area.y + area.h * .9)
    gsap.from(c, { autoAlpha: 0, delay: start })
    await wait(start)
    for (;;) {
      await wait(rand(1.2, 3))
      if (!s.visible || document.hidden || Date.now() - userAt < 2500) continue
      const it = s.items.get('n' + Math.floor(rand(0, 6.99)))
      if (!it || it.held || it.busy) continue
      it.busy = true
      const p = s.pos(it)
      await to(c, { x: p.x + n * .55, y: p.y + n * .5, duration: rand(.7, 1.1), ease: 'power2.inOut' })
      if (!it.held && !before && Date.now() - userAt > 900) {
        const dx = clamp(area.x - p.x, area.x + area.w - n - p.x, rand(-120, 120)), dy = clamp(area.y - p.y, area.y + area.h - n - p.y, rand(-70, 70))
        gsap.to(it.node, { x: p.x + dx, y: p.y + dy, rotation: rand(-6, 6), duration: .9, ease: 'power2.inOut', overwrite: 'auto' })
        await to(c, { x: '+=' + dx, y: '+=' + dy, duration: .9, ease: 'power2.inOut' })
      }
      it.busy = false
      await to(c, { x: area.x + area.w * rand(.05, .95), y: area.y + area.h * rand(.1, .95), duration: 1.1, ease: 'power2.inOut' })
    }
  }
  if (!calm) { teammate('Ben', 2); teammate('Meera', 3.4) }

  addEventListener('resize', gsap.utils.pipe(() => {
    const w = innerWidth; if (w === hero.w) return; hero.w = w
    frames.forEach(f => f.remove()); frames = []; before = null; measure()
    TEXTS.forEach((_, i) => { const it = s.items.get('n' + i); it.w = n; it.h = n * .86; it.node.style.width = n + 'px'; it.node.style.height = it.h + 'px'; gsap.killTweensOf(it.node); gsap.set(it.node, messAt(i)) })
    say('7 notes, no order yet', 'Drag them about, or let the facilitator sort them', 'Cluster notes')
  }))
  return { w: innerWidth }
})()

document.fonts.ready.then(() => {
  const line = $('.marked path')
  if (calm) return
  // SplitText keeps the words readable to screen readers through aria-label
  const h = $('.hero h1')
  const words = new SplitText($$('.hero-text p'), { type: 'lines' })
  gsap.timeline()
    .from(h, { yPercent: 14, autoAlpha: 0, duration: .8, ease: 'expo.out' })
    .fromTo(line, { drawSVG: '0%' }, { drawSVG: '100%', duration: .75, ease: 'power2.inOut' }, .5)
    .from(words.lines, { y: 18, autoAlpha: 0, stagger: .07, duration: .6, ease: 'power3.out' }, .35)
    .from('.hero-text .row, .hero-text small', { y: 14, autoAlpha: 0, stagger: .08, duration: .5 }, .7)
})

/* ---------- 2. the retro story, scrubbed by scroll ---------- */
{
  const THEMES = [
    ['Slow and unstable tooling', ['CI takes 40 minutes', 'Flaky login test', 'Staging is often broken', 'Cache the CI install step', 'Alerts are noisy', 'Nightly staging reset']],
    ['Unclear ownership', ['No owner for docs', 'Who fixes the seed job?', 'Two teams, one config', 'Give docs an owner', 'Reviews wait for days', 'Runbooks are stale']],
    ['Moving scope', ['Specs change mid sprint', 'Freeze specs on Monday', 'Too many side quests', 'Demo date moved twice', 'Copy arrived late', 'Agree a cut-off']],
    ['What to keep doing', ['Release shipped on time', 'Pairing on the parser', 'New on-call rota works', 'Docs week helped', 'Short standups', 'Friday demos']],
  ]
  const world = $('#world'), stage = $('.stage')
  const N = 104, H = 88, G = 12, P = 14, fw = 2 * N + G + 2 * P, fh = 3 * H + 2 * G + 2 * P
  const caps = $$('.captions h2'), bar = $('.progress')

  function build(tall) {
    world.replaceChildren()
    const cols = tall ? 2 : 4, W = cols * fw + (cols - 1) * 28, top = Math.ceil(4 / cols) * (fh + 48) - 48
    const frames = [], notes = []
    THEMES.forEach(([title, texts], t) => {
      const x = (t % cols) * (fw + 28), y = Math.floor(t / cols) * (fh + 48)
      const f = el('div', 'frame', `<b>${title}</b>`, world)
      gsap.set(f, { x, y, width: fw, height: fh }); frames.push(f)
      texts.forEach((text, k) => notes.push({ text, x: x + P + (k % 2) * (N + G), y: y + P + Math.floor(k / 2) * (H + G) }))
    })
    notes.forEach(o => {
      o.node = el('div', 'obj note', `<span>${o.text}</span>`, world)
      gsap.set(o.node, { width: N, height: H })
    })
    // a mess that covers the wall evenly: shuffled cells, then jitter
    const mc = tall ? 4 : 8, mr = 24 / mc, cells = gsap.utils.shuffle([...Array(24).keys()])
    notes.forEach((o, i) => {
      const c = cells[i]
      o.mx = (c % mc) * (W - N) / (mc - 1) + rand(-14, 14); o.my = Math.floor(c / mc) * (top - H) / (mr - 1) + rand(-18, 18); o.mr = rand(-9, 9)
    })
    const sh = tall ? 430 : 218, sum = el('div', 'summary', `<b>The team ships well, and slow tooling costs the most time.</b><ul><li>CI and staging came up in 6 notes</li><li>Specs change after work has started</li><li>Docs have no owner</li></ul>`, world)
    gsap.set(sum, { x: 0, y: top + 56, width: W, height: sh })
    const acts = [['Cache the CI install step', 'Ana, Friday'], ['Freeze specs each Monday', 'Ben'], ['Name a docs owner', 'No owner yet']].map(([text, who], i) => {
      const x = (tall ? 22 : W - 3 * (N + 26) - 8) + i * (N + 26), y = top + 56 + (tall ? 230 : 38)
      const node = el('div', 'obj note', `<span>${text}</span>`, world), own = el('div', 'owner', who, world)
      gsap.set(node, { width: N, height: H, x, y }); gsap.set(own, { x: x + 2, y: y + H + 10 })
      return [node, own]
    })
    const names = ['Ben', 'Meera', 'Lena', 'Tom'], cursors = names.map((nm, i) => cursor(world, nm, W * (.15 + i * .24), top + 200))
    return { W, top, sh, frames, notes, sum, acts, cursors }
  }

  const mm = gsap.matchMedia()
  mm.add({ tall: '(max-width: 899px)', wide: '(min-width: 900px)', calm: '(prefers-reduced-motion: reduce)' }, ctx => {
    const { tall, calm } = ctx.conditions, b = build(tall)
    const capH = () => caps[0].offsetTop + $('.captions').offsetTop + $('.captions').offsetHeight + 44
    const fit = (w, h) => { // scale and place a world-sized box in the free part of the stage
      const vw = stage.clientWidth, vh = stage.clientHeight, t = capH(), k = Math.min((vw - (tall ? 32 : vw * .1)) / w, (vh - t - (tall ? 96 : 60)) / h, 1.5)
      return { scale: k, x: (vw - w * k) / 2, y: t + (vh - t - (tall ? 90 : 40) - h * k) / 2 }
    }
    const near = () => fit(b.W, b.top)
    // a phone is too narrow to show both, so its camera moves down to the summary
    const far = () => { if (!tall) return fit(b.W, b.top + 56 + b.sh); const f = fit(b.W, b.sh); return { ...f, y: f.y - (b.top + 56) * f.scale } }
    if (calm) { gsap.set(world, far()); b.notes.forEach(o => gsap.set(o.node, { x: o.x, y: o.y })); gsap.set(caps.slice(1), { autoAlpha: 0 }); gsap.set(b.cursors, { autoAlpha: 0 }); return }

    gsap.set(caps.slice(1), { autoAlpha: 0, y: 30 })
    const tl = gsap.timeline({
      defaults: { ease: 'power2.inOut' },
      scrollTrigger: { trigger: stage, pin: true, start: 'top top', end: () => '+=' + innerHeight * 3.4, scrub: .6, invalidateOnRefresh: true, anticipatePin: 1 },
    })
    const swap = (i, at) => tl.to(caps[i], { autoAlpha: 0, y: -30, duration: .35 }, at).to(caps[i + 1], { autoAlpha: 1, y: 0, duration: .45 }, at + .25)
    tl.set({}, {}, 0)
    tl.fromTo(world, { x: () => near().x, y: () => near().y, scale: () => near().scale }, { x: () => near().x, y: () => near().y, scale: () => near().scale, duration: .01 }, 0)
    // a third of the wall is there on arrival, so the stage is never empty; the rest fly in with the scroll
    const early = b.notes.filter((_, i) => i % 3 === 0); early.forEach(o => gsap.set(o.node, { x: o.mx, y: o.my, rotation: o.mr })) // placed first: a refresh returns them to what the tween saw
    gsap.from(early.map(o => o.node), { scale: 0, duration: .5, stagger: .06, ease: 'back.out(1.7)', scrollTrigger: { trigger: stage, start: 'top 65%' } })
    b.notes.forEach((o, i) => {
      if (i % 3 === 0) return
      const a = rand(0, Math.PI * 2)
      tl.fromTo(o.node, { x: b.W / 2 + Math.cos(a) * b.W * .9, y: b.top / 2 + Math.sin(a) * b.top * 2.2, rotation: rand(-120, 120), autoAlpha: 0 },
        { x: o.mx, y: o.my, rotation: o.mr, autoAlpha: 1, duration: .9, ease: 'power3.out' }, i * .06)
    })
    b.cursors.forEach((c, i) => tl.to(c, { keyframes: [0, 1, 2, 3].map(k => { const o = b.notes[(i * 6 + k * 5) % 24]; return { x: o.mx + N * .7, y: o.my + H * .7 } }), duration: 2.2, ease: 'none' }, .1))
    // cluster
    swap(0, 2.5)
    tl.fromTo(bar, { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: .3 }, 2.6)
      .to($('i b', bar), { scaleX: 1, duration: 1.9, ease: 'none' }, 2.8)
    tl.to(b.notes.map(o => o.node), { outline: '2px dashed #6f8cf2', outlineOffset: 3, duration: .2, stagger: .015 }, 2.7)
    b.notes.forEach((o, i) => tl.to(o.node, { x: o.x, y: o.y, rotation: 0, duration: .8, ease: 'power3.inOut' }, 3.4 + (i % 6) * .05 + Math.floor(i / 6) * .12))
    tl.from(b.frames, { autoAlpha: 0, scale: .94, duration: .5, stagger: .12 }, 3.7)
      .to(b.notes.map(o => o.node), { outlineColor: 'rgba(111,140,242,0)', duration: .3 }, 4.6)
      .to(b.cursors, { autoAlpha: 0, duration: .4 }, 3.2)
    // summary, with the camera stepping back
    swap(1, 5.1)
    tl.to(world, { x: () => far().x, y: () => far().y, scale: () => far().scale, duration: 1 }, 5.1)
      .to(tall ? [...b.frames, ...b.notes.map(o => o.node)] : {}, { autoAlpha: 0, duration: .5 }, 5.2)
      .from(b.sum, { autoAlpha: 0, y: '+=60', duration: .6 }, 5.5)
      .from($$('li', b.sum), { autoAlpha: 0, x: -14, duration: .3, stagger: .12 }, 5.9)
      .from(b.acts.map(a => a[0]), { scale: 0, rotation: -18, duration: .45, stagger: .14, ease: 'back.out(1.8)' }, 6.2)
      .from(b.acts.map(a => a[1]), { autoAlpha: 0, duration: .3, stagger: .14 }, 6.5)
      .to(bar, { autoAlpha: 0, y: 30, duration: .3 }, 5.3)
      .to({}, { duration: .9 })
    const words = [[2.6, 'Reading 24 notes'], [3.2, 'Finding themes'], [3.9, 'Placing notes into themes'], [4.6, 'Adding to the board']]
    tl.eventCallback('onUpdate', () => { const t = tl.time(), w = words.findLast(w => t >= w[0]) ?? words[0]; const s = $('span', bar); if (s.textContent !== w[1]) s.textContent = w[1] })
  })
}

/* ---------- 3. two documents and a wire ---------- */
{
  const pair = $('#pair'), plug = $('#plug'), note = $('#merge-note'), wire = $('.wire')
  const START = { a: ['CI takes 40 minutes', .06, .10], b: ['Specs change mid sprint', .52, .18], c: ['No owner for docs', .22, .56] }
  let online = true, busy = 0
  const sides = {}
  const other = k => (k === 'a' ? 'b' : 'a')

  for (const k of ['a', 'b']) {
    const win = $(`.win[data-side=${k}]`), root = $('.surface', win), doc = new Y.Doc(), notes = doc.getMap('notes')
    const side = sides[k] = { k, win, root, doc, notes, waiting: 0, em: $('.status em', win) }
    const size = () => { const w = root.clientWidth; return { n: Math.min(138, w * .32), W: w, H: root.clientHeight } }
    side.surface = new Surface(root, {
      start() { side.touched = Date.now() },
      move(it, done) {
        const { n, W, H } = size(), p = side.surface.pos(it), now = Date.now()
        side.touched = now
        if (!done && now - (it.sent ?? 0) < 50) return
        it.sent = now
        doc.transact(() => { const m = notes.get(it.id); m.set('x', p.x / (W - n)); m.set('y', p.y / (H - n * .8)) }, 'me')
        if (done) edited(side)
      },
      click(it) { it.area.focus() },
    })
    side.render = remote => {
      const { n, W, H } = size()
      notes.forEach((m, id) => {
        const x = m.get('x') * (W - n), y = m.get('y') * (H - n * .8), text = m.get('text').toString()
        let it = side.surface.items.get(id)
        if (!it) {
          it = side.surface.add(id, { x, y, w: n, h: n * .8 })
          it.label.remove()
          it.area = el('textarea', '', '', it.node); it.area.maxLength = 80; it.area.setAttribute('aria-label', 'Note text'); it.area.tabIndex = -1
          it.area.oninput = () => { side.touched = Date.now(); setText(m.get('text'), it.area.value); clearTimeout(it.t); it.t = setTimeout(() => edited(side), 500) }
          it.area.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') it.area.blur() }
          it.node.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === it.node) { e.preventDefault(); it.area.focus() } })
        } else if (!it.held && !it.drag.isThrowing) gsap.to(it.node, { x, y, duration: remote ? .18 : 0, overwrite: 'auto' })
        if (it.area.value !== text) { // keep the caret where the person left it
          const [s, e] = [it.area.selectionStart, it.area.selectionEnd]; it.area.value = text
          if (document.activeElement === it.area) it.area.setSelectionRange(s, e)
        }
        it.area.style.paddingTop = Math.max(8, (n * .8 - Math.ceil(text.length / 13) * 19) / 2) + 'px'
      })
    }
    doc.on('update', (u, origin) => {
      side.render(origin === 'wire')
      if (origin !== 'wire' && origin !== 'seed' && online) { packet(k); setTimeout(() => online && Y.applyUpdate(sides[other(k)].doc, u, 'wire'), calm ? 0 : 160) }
    })
    addEventListener('resize', () => { const { n } = size(); side.surface.items.forEach(it => { it.w = n; it.h = n * .8; it.node.style.width = n + 'px'; it.node.style.height = it.h + 'px' }); side.render() })
  }
  function setText(t, s) { // change only the part that differs, so the other person's letters stay
    const a = t.toString(); let i = 0, j = 0
    while (i < a.length && i < s.length && a[i] === s[i]) i++
    while (j < a.length - i && j < s.length - i && a[a.length - 1 - j] === s[s.length - 1 - j]) j++
    t.doc.transact(() => { if (a.length - i - j) t.delete(i, a.length - i - j); if (s.length - i - j) t.insert(i, s.slice(i, s.length - j)) }, 'me')
  }
  // both sides must start from the same history, so the seed is made once and copied
  const seed = new Y.Doc(); seed.transact(() => { for (const id in START) { const [t, x, y] = START[id], m = new Y.Map(); m.set('x', x); m.set('y', y); m.set('text', new Y.Text(t)); seed.getMap('notes').set(id, m) } })
  for (const k in sides) Y.applyUpdate(sides[k].doc, Y.encodeStateAsUpdate(seed), 'seed')

  function edited(side) { if (!online) { side.waiting++; status() } }
  function status() {
    pair.classList.toggle('off', !online)
    for (const k in sides) { const w = sides[k].waiting; sides[k].em.textContent = online ? 'Saved' : w ? `Offline, ${w} edit${w > 1 ? 's' : ''} waiting` : 'Offline' }
  }

  // the wire
  const L = $('.l', wire), R = $('.r', wire), w = { gap: 0, sag: 14 }
  let ends
  function measure() {
    const r = pair.getBoundingClientRect(), a = sides.a.win.getBoundingClientRect(), b = sides.b.win.getBoundingClientRect(), tall = b.top > a.bottom
    ends = tall ? { tall, a: [r.width / 2, a.bottom - r.top], b: [r.width / 2, b.top - r.top] } : { tall, a: [a.right - r.left, r.height / 2], b: [b.left - r.left, r.height / 2] }
    string()
  }
  function string() {
    const [ax, ay] = ends.a, [bx, by] = ends.b, mx = (ax + bx) / 2, my = (ay + by) / 2, g = w.gap, s = w.sag
    if (ends.tall) { L.setAttribute('d', `M${ax} ${ay}Q${ax + s} ${(ay + my) / 2} ${mx + g * .5} ${my - g}`); R.setAttribute('d', `M${bx} ${by}Q${bx - s} ${(by + my) / 2} ${mx - g * .5} ${my + g}`) }
    else { L.setAttribute('d', `M${ax} ${ay}Q${(ax + mx) / 2} ${ay + s} ${mx - g} ${my + g * 1.6}`); R.setAttribute('d', `M${bx} ${by}Q${(bx + mx) / 2} ${by + s} ${mx + g} ${my + g * 1.6}`) }
  }
  measure(); addEventListener('resize', measure); ScrollTrigger.addEventListener('refresh', measure)
  let last = 0
  function packet(from, force) {
    const now = performance.now(); if (calm || (!force && now - last < 90)) return; last = now
    const c = svg('circle', { r: 6 }, $('.packets', wire)), p = { t: 0 }, first = from === 'a' ? L : R, second = from === 'a' ? R : L
    gsap.to(p, { t: 2, duration: .5, ease: 'none', onUpdate() {
      const path = p.t < 1 ? first : second, l = path.getTotalLength(), q = path.getPointAtLength(p.t < 1 ? p.t * l : (2 - p.t) * l)
      c.setAttribute('cx', q.x); c.setAttribute('cy', q.y)
    }, onComplete: () => c.remove() })
  }

  plug.onclick = () => {
    online = !online
    plug.setAttribute('aria-pressed', !online); $('span', plug).textContent = online ? 'Cut the wire' : 'Join it again'
    if (!online) {
      gsap.to(w, { gap: 30, sag: 46, duration: 1.1, ease: 'elastic.out(1.1,.35)', onUpdate: string })
      gsap.fromTo(plug, { rotation: -7 }, { rotation: 0, duration: .8, ease: 'elastic.out(1.4,.3)' })
      note.textContent = 'Offline on both sides. Move a note or type in one. Ben is still working too.'
      status(); benSoon(.8)
    } else {
      const sent = sides.a.waiting, got = sides.b.waiting
      sides.a.waiting = sides.b.waiting = 0
      gsap.to(w, { gap: 0, sag: 14, duration: .7, ease: 'elastic.out(1,.4)', onUpdate: string })
      status()
      const changed = { a: diff(sides.a, sides.b), b: diff(sides.b, sides.a) }
      for (let i = 0; i < 5; i++) gsap.delayedCall(i * .09, () => { packet('a', 1); packet('b', 1) })
      gsap.delayedCall(.5, () => { // the whole of synchronisation: send what the other side lacks
        for (const k in sides) { const o = sides[other(k)]; Y.applyUpdate(sides[k].doc, Y.encodeStateAsUpdate(o.doc, Y.encodeStateVector(sides[k].doc)), 'wire') }
        for (const k in changed) for (const id of changed[k]) { const n = sides[k].surface.items.get(id).node; n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash') }
        note.textContent = `Back online. Sent ${sent} of your edits, received ${got} from Ben. Nothing was lost.`
      })
    }
  }
  const diff = (x, y) => [...x.notes.keys()].filter(id => JSON.stringify(x.notes.get(id)) !== JSON.stringify(y.notes.get(id)))

  // Ben edits in his own window: he moves a note, adds a thought, takes it back
  const ben = cursor(sides.b.root, 'Ben', 60, 200)
  const SCRIPT = [['type', 'b', ', again'], ['move', 'c', .62, .60], ['type', 'a', ' on a good day'], ['move', 'a', .30, .04], ['clear'], ['move', 'c', .16, .58], ['move', 'a', .04, .12]]
  let step = 0, call
  function benSoon(s) { call?.kill(); call = gsap.delayedCall(s, act) }
  async function act() {
    const s = sides.b
    if (busy || !s.surface.visible || Date.now() - (s.touched ?? 0) < 4000 || document.hidden) return benSoon(1.5)
    busy = 1
    const [kind, id, p, q] = SCRIPT[step++ % SCRIPT.length]
    if (kind === 'clear') { for (const i in START) { const t = s.notes.get(i).get('text'), v = t.toString(); for (const [, , add] of SCRIPT.filter(x => x[0] === 'type')) if (v.includes(add)) t.delete(v.indexOf(add), add.length) } }
    else {
      const it = s.surface.items.get(id), at = s.surface.pos(it)
      await to(ben, { x: at.x + it.w * .7, y: at.y + it.h * .7, duration: .8, ease: 'power2.inOut' })
      const m = s.notes.get(id)
      if (kind === 'move' && !it.held) {
        const o = { x: m.get('x'), y: m.get('y') }, W = s.root.clientWidth - it.w, H = s.root.clientHeight - it.h; let sent = 0
        await to(o, { x: p, y: q, duration: .9, ease: 'power2.inOut', onUpdate() {
          gsap.set(ben, { x: o.x * W + it.w * .7, y: o.y * H + it.h * .7 })
          if (performance.now() - sent > 50) { sent = performance.now(); s.doc.transact(() => { m.set('x', o.x); m.set('y', o.y) }) }
        } })
        s.doc.transact(() => { m.set('x', p); m.set('y', q) }); edited(s)
      } else if (kind === 'type' && !m.get('text').toString().includes(p)) {
        for (const ch of p) { const t = m.get('text'); if (t.length < 80) t.insert(t.length, ch); await wait(.07) }
        edited(s)
      }
    }
    busy = 0; benSoon(online ? 2.2 : 1)
  }
  if (!calm) benSoon(1); else ben.remove()
}

/* ---------- 4. words to a diagram ---------- */
{
  const D = [
    { chip: 'URL shortener', text: 'Draw the architecture of a URL shortener. Reads are far more common than writes.',
      nodes: { web: ['Browser', 0, .5], lb: ['Load balancer', 1, .5], sh: ['Shorten API', 2, .22], re: ['Redirect API', 2, .74], key: ['Key generator', 3, .1, 'store'], rc: ['Redis cache', 3, .5, 'hot'], pg: ['Postgres', 3, .88, 'store'] },
      links: [['web', 'lb'], ['lb', 'sh'], ['lb', 're'], ['sh', 'key'], ['re', 'rc', 'lookup'], ['re', 'pg']] },
    { chip: 'Sign-up flow', text: 'Sign-up flow with an email check.',
      nodes: { f: ['Sign-up form', 0, .5], v: ['Email known?', 1, .5], l: ['Offer log in', 2, .16], c: ['Create account', 2, .7], m: ['Send link', 3, .84, 'store'], w: ['First board', 3, .4, 'hot'] },
      links: [['f', 'v'], ['v', 'l', 'yes'], ['v', 'c', 'no'], ['c', 'm'], ['c', 'w']] },
    { chip: 'Event pipeline', text: 'An event pipeline with retries.',
      nodes: { p: ['Producer', 0, .5], q: ['Queue', 1, .5, 'store'], w: ['Worker', 2, .5], d: ['Database', 3, .2, 'hot'], r: ['Retry queue', 2, .92, 'store'], x: ['Dead letters', 3, .8, 'store'] },
      links: [['p', 'q'], ['q', 'w'], ['w', 'd'], ['w', 'r', 'failed'], ['r', 'x', '3 tries']] },
  ]
  const root = $('#draw-surface'), s = new Surface(root), prompt = $('#prompt'), chips = $('.chips'); let run = 0, now = 0
  D.forEach((d, i) => { const b = el('button', '', d.chip, chips); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.onclick = () => draw(i) })
  const place = ([, rank, lane]) => {
    const W = root.clientWidth, H = root.clientHeight, tall = W < 700, w = tall ? Math.min(128, W * .29) : Math.min(168, W * .16), h = tall ? 56 : 68, m = tall ? 16 : 44
    return tall ? { x: m + lane * (W - w - 2 * m), y: 24 + rank / 3 * (H - h - 48), w, h } : { x: m + rank / 3 * (W - w - 2 * m), y: 32 + lane * (H - h - 64), w, h }
  }
  async function draw(i) {
    const me = ++run, d = D[now = i]
    $$('button', chips).forEach((b, k) => b.setAttribute('aria-pressed', k === i))
    if (s.items.size) { // undo leaves an outline for a moment, as it does in the product
      s.items.forEach(it => { const g = el('div', 'ghost', '', root), p = s.pos(it); gsap.set(g, { x: p.x, y: p.y, width: it.w, height: it.h }); gsap.to(g, { autoAlpha: 0, duration: .9, onComplete: () => g.remove() }) })
      s.clear()
    }
    if (calm) prompt.textContent = d.text
    else { prompt.textContent = ''; for (const ch of d.text) { prompt.textContent += ch; await wait(.018); if (me !== run) return } await wait(.25) }
    if (me !== run) return
    const order = Object.keys(d.nodes).sort((a, b) => d.nodes[a][1] - d.nodes[b][1])
    order.forEach(id => { const n = d.nodes[id]; const it = s.add(id, { cls: 'box ' + (n[3] ?? ''), ...place(n), text: n[0] }); gsap.from(it.node, { scale: 0, duration: .55, ease: 'back.out(1.7)', delay: n[1] * .22 + n[2] * .1 }) })
    d.links.forEach(([a, b, t]) => {
      const l = s.link(a, b, t), delay = .25 + d.nodes[b][1] * .22
      s.route()
      l.path.removeAttribute('marker-end')
      gsap.fromTo(l.path, { drawSVG: '0%' }, { drawSVG: '100%', duration: .45, delay, ease: 'power2.inOut', onComplete() { l.path.setAttribute('marker-end', 'url(#arrow)'); l.path.style.strokeDasharray = l.path.style.strokeDashoffset = '' } })
      l.text && gsap.from(l.text, { autoAlpha: 0, delay: delay + .4 })
    })
  }
  ScrollTrigger.create({ trigger: root, start: 'top 75%', once: true, onEnter: () => run || draw(0) })
  let w0 = innerWidth
  addEventListener('resize', () => { if (innerWidth === w0 || !s.items.size) return; w0 = innerWidth; s.items.forEach((it, id) => { const p = place(D[now].nodes[id]); it.w = p.w; it.h = p.h; it.node.style.width = p.w + 'px'; it.node.style.height = p.h + 'px'; gsap.set(it.node, { x: p.x, y: p.y }) }) })
}

/* ---------- 5a. undo ---------- */
{
  const root = $('#undo-surface'), say = $('#undo-say'), btn = $('#undo-btn'), modes = $$('#undo-mode button')
  const s = new Surface(root); let mirro = true, ready = false, it, ben, run = 0
  const at = f => 20 + f * (root.clientWidth - 40 - 116)
  async function play() {
    const me = ++run; ready = false; btn.disabled = true; s.clear(); $$('.cursor,.trail', root).forEach(n => n.remove())
    it = s.add('n', { x: at(0), y: 92, w: 116, h: 100, text: 'Plan the release', drag: false })
    gsap.from(it.node, { scale: 0, duration: .4, ease: 'back.out(2)' }); say.textContent = 'You wrote a note.'
    mark(0, 'you wrote it')
    await wait(.9); if (me !== run) return
    say.textContent = 'You moved it.'; await to(it.node, { x: at(.42), duration: .7, ease: 'power2.inOut' }); mark(.42, 'you moved it')
    await wait(.5); if (me !== run) return
    ben = cursor(root, 'Ben', at(.7), 250); await to(ben, { x: at(.42) + 80, y: 160, duration: .6, ease: 'power2.inOut' }); if (me !== run) return
    say.textContent = 'Ben moved it further. Press undo.'
    gsap.to(ben, { x: at(1) + 80, duration: .8, ease: 'power2.inOut' }); await to(it.node, { x: at(1), duration: .8, ease: 'power2.inOut' }); mark(1, 'Ben moved it')
    if (me === run) { ready = true; btn.disabled = false }
  }
  const mark = (f, t) => { const m = el('div', 'trail', t, root); gsap.set(m, { x: at(f) + 58, xPercent: f === 1 ? -70 : f ? -50 : -40, y: f === .42 && root.clientWidth < 480 ? 234 : 212 }); gsap.from(m, { autoAlpha: 0, duration: .3 }) }
  async function undo() {
    if (!ready) return; ready = false; const me = run
    if (mirro) {
      gsap.fromTo(it.node, { boxShadow: '0 0 0 5px #AFC0FA' }, { boxShadow: '0 0 0 0px #AFC0FA', duration: 1.8 })
      gsap.fromTo(it.node, { x: at(1) - 10 }, { x: at(1), duration: .7, ease: 'elastic.out(1.2,.3)' })
      say.textContent = 'Kept. Ben has changed this since, so your undo leaves it alone.'
    } else {
      gsap.to(it.node, { scale: 0, rotation: 30, autoAlpha: 0, duration: .45, ease: 'back.in(2)' })
      say.textContent = 'Gone. The tool skipped your old move, undid the note itself, and took Ben’s work with it.'
    }
    await wait(4.5); if (me === run) play()
  }
  btn.onclick = undo
  modes.forEach((b, i) => b.onclick = () => { mirro = !i; modes.forEach((m, k) => m.setAttribute('aria-pressed', k === i)); play() })
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && s.visible && !/TEXTAREA|INPUT/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); undo() } })
  ScrollTrigger.create({ trigger: root, start: 'top 80%', once: true, onEnter: play })
}

/* ---------- 5b. roles ---------- */
{
  const root = $('#role-surface'), say = $('#role-say'), modes = $$('#role-mode button'); let role = 'Editor', home = {}, pins = 0
  const WORDS = { Viewer: 'Viewers can open, pan, zoom and export.', Commenter: 'Commenters can also start threads. Click a note.', Editor: 'Editors can change anything on the board.' }
  const s = new Surface(root, {
    start(it) { home[it.id] = home[it.id] ?? s.pos(it) },
    move(it, done) {
      if (role === 'Editor') { if (done) home[it.id] = s.pos(it); return }
      if (!done) return
      it.drag.tween?.kill()
      gsap.to(it.node, { ...home[it.id], duration: .7, ease: 'elastic.out(1,.45)', overwrite: true, onComplete: () => it.drag.update() })
      say.textContent = `Refused with 403. Moving a note needs the editor role, and this is a ${role.toLowerCase()}.`
    },
    click(it) {
      if (role !== 'Commenter') return
      const p = s.pos(it), pin = el('div', 'pin', ++pins, root)
      gsap.fromTo(pin, { x: p.x + it.w - 14, y: p.y - 40, scale: 0 }, { y: p.y - 14, scale: 1, duration: .5, ease: 'bounce.out' })
      say.textContent = 'A thread starts on the note, and its pin will follow it.'; it.pins = [...(it.pins ?? []), pin]
    },
  })
  const W = root.clientWidth
  ;[['Freeze specs on Monday', .07, 40], ['Reviews wait for days', .55, 60], ['Docs week helped', .28, 165]].forEach(([text, fx, y], i) => { const it = s.add('r' + i, { x: fx * W, y, w: 112, h: 94, text }); home[it.id] = { x: fx * W, y } })
  gsap.ticker.add(() => s.visible && s.items.forEach(it => it.pins?.forEach((p, i) => { if (!gsap.isTweening(p)) { const q = s.pos(it); gsap.set(p, { x: q.x + it.w - 14 - i * 20, y: q.y - 14 }) } })))
  modes.forEach(b => b.onclick = () => { role = b.textContent; modes.forEach(m => m.setAttribute('aria-pressed', m === b)); say.textContent = WORDS[role]; gsap.to(s.svg.parentNode.querySelectorAll('.obj'), { opacity: role === 'Editor' ? 1 : .92, duration: .2 }) })
}

/* ---------- 6. templates: a rail you can throw ---------- */
{
  const cards = $('.cards'), rail = $('#rail')
  const free = () => Math.min(0, rail.clientWidth - cards.scrollWidth - parseFloat(getComputedStyle(rail).paddingLeft) * 2)
  const d = Draggable.create(cards, { type: 'x', inertia: !calm, edgeResistance: .85, dragClickables: true, minimumMovement: 6, bounds: { minX: free(), maxX: 0 }, allowNativeTouchScrolling: true, onPress() { this.vars.inertia = false }, onDragStart() { this.vars.inertia = !calm } })[0]
  addEventListener('resize', () => { d.applyBounds({ minX: free(), maxX: 0 }) })
  cards.addEventListener('focusin', e => { const a = e.target.closest('a'), x = clamp(free(), 0, -(a.offsetLeft - cards.offsetLeft)); if (a.matches(':focus-visible')) { gsap.to(cards, { x, duration: .3 }); rail.scrollLeft = 0 } })
  cards.addEventListener('dragstart', e => e.preventDefault())
  if (!calm) {
    $$('a', cards).forEach(a => a.addEventListener('pointerenter', () => gsap.fromTo($$('.n rect,.m rect,.s rect', a), { scale: .7, rotation: () => rand(-14, 14) }, { scale: 1, rotation: 0, duration: .6, stagger: .025, ease: 'back.out(2.500)', overwrite: true })))
    gsap.from($$('a', cards), { x: 160, rotation: 5, stagger: .07, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: rail, start: 'top 85%' } })
  }
}

/* ---------- 7. the pad ---------- */
{
  const pad = $('#pad'), Q = ['Pull this sheet off', 'What slowed us down this week?', 'What would we never build again?', 'Which step do new users give up on?', 'What breaks first at ten times the load?', 'Who decides, and by when?', 'What are we pretending not to know?']
  let i = 0
  const sheet = under => {
    const e = el('div', 'sheetlet', '', null); e.textContent = Q[i++ % Q.length]
    under ? pad.prepend(e) : pad.append(e); return e
  }
  const stack = [sheet(), sheet(true), sheet(true), sheet(true)]
  const settle = () => stack.forEach((e, k) => { gsap.to(e, { x: 0, y: k * 5, rotation: [0, 1.2, -1, .6][k] ?? 0, duration: .35 }); e.toggleAttribute('aria-hidden', !!k) })
  function arm() {
    const e = stack[0]; e.tabIndex = 0; e.setAttribute('role', 'button'); e.setAttribute('aria-label', e.textContent + '. Press Enter for the next sheet')
    const off = (vx = 500, vy = -300) => {
      d.kill(); stack.shift()
      const far = innerWidth * .9
      gsap.to(e, { x: '+=' + (Math.sign(vx) || 1) * far, y: '+=' + (vy * .5 + 260), rotation: Math.sign(vx) * rand(40, 90), duration: 1, ease: 'power1.in', onComplete: () => e.remove() })
      gsap.to(e, { autoAlpha: 0, duration: .3, delay: .7 })
      stack.push(sheet(true)); settle(); arm(); if (document.activeElement === e) stack[0].focus({ preventScroll: true })
    }
    const d = Draggable.create(e, { type: 'x,y', onDrag() { gsap.set(e, { rotation: this.x * .05, skewX: clamp(-6, 6, this.x * .02) }) },
      onDragEnd() { const vx = InertiaPlugin.getVelocity(e, 'x'), vy = InertiaPlugin.getVelocity(e, 'y'); Math.hypot(this.x, this.y) > 90 || Math.hypot(vx, vy) > 500 ? off(vx || this.x, vy) : gsap.to(e, { x: 0, y: 0, rotation: 0, skewX: 0, duration: .6, ease: 'elastic.out(1,.5)' }) },
      onClick: () => off(rand([-500, 500])) })[0]
    InertiaPlugin.track(e, 'x,y')
    e.onkeydown = k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); off(rand([-500, 500])) } }
  }
  settle(); arm()
}

/* ---------- headings arrive like marker strokes, the map follows the page ---------- */
if (!calm) document.fonts.ready.then(() => $$('.merge h2,.draw h2,.rules h2,.templates h2,.last h2').forEach(h => {
  const t = new SplitText(h, { type: 'lines', mask: 'lines' })
  gsap.from(t.lines, { yPercent: 105, duration: .9, stagger: .09, ease: 'expo.out', scrollTrigger: { trigger: h, start: 'top 85%' }, onComplete: () => t.revert() })
}))
{
  const map = $('#map'), secs = $$('[data-map]'), view = el('b'), blocks = secs.map(s => el('i', s.classList.contains('merge') ? 'dark' : '', '', map)); map.append(view)
  const H = 148 - 12, total = () => document.documentElement.scrollHeight
  const layout = () => { secs.forEach((s, i) => { const r = s.getBoundingClientRect(); blocks[i].style.top = 5 + (r.top + scrollY) / total() * H + 'px'; blocks[i].style.height = Math.max(2, r.height / total() * H - 2) + 'px' }); follow() }
  const follow = () => { view.style.top = 3 + scrollY / total() * H + 'px'; view.style.height = Math.max(10, innerHeight / total() * H + 4) + 'px' }
  addEventListener('scroll', follow, { passive: true }); ScrollTrigger.addEventListener('refresh', layout); addEventListener('load', layout)
  const jump = e => scrollTo({ top: (e.clientY - map.getBoundingClientRect().top - 5) / H * total() - innerHeight / 2 })
  map.onpointerdown = e => { map.setPointerCapture(e.pointerId); jump(e); map.onpointermove = jump }; map.onpointerup = () => (map.onpointermove = null)
  ScrollTrigger.create({ start: 200, end: 'max', onToggle: s => gsap.to(map, { autoAlpha: s.isActive ? 1 : 0, duration: .2 }) })
}

/* Someone already signed in goes to their boards. A static host without the API simply stays here. */
if (location.protocol.startsWith('http')) fetch('/api/me').then(r => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : null)).then(me => { if (me?.workspaces?.[0] && !location.hash && !document.referrer.startsWith(location.origin)) location.replace('/w/' + me.workspaces[0].slug) }).catch(() => {})
