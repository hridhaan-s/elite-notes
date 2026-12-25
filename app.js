const $ = s => document.querySelector(s)
const bar = $('#bar'), view = $('#view'), panel = $('#panel')
const papers = {}, state = {}, timers = {}
const COLORS = ['#1f4fd8', '#e5382c', '#1f7a4d', '#1c1d20']
const TOOLS = { pen: 'Pen', hl: 'Highlighter', erase: 'Eraser' }
const mark = '<svg class="mark" width="13" height="15" viewBox="0 0 14 16" aria-hidden="true"><path d="M2 1.5h10v13l-5-4-5 4z"/></svg>'
let paper = null, current = null, drawing = false, tool = 'pen', color = COLORS[0], history = [], stylus = false, tab = 'todo', book = 'Maths'

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const math = el => renderMathInElement(el, {
  delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }],
  ignoredTags: ['script', 'style', 'textarea', 'svg']
})
const name = q => q.label || `Q${q.n}`
const asked = q => {
  const like = q.seen.filter(s => /same type/.test(s)).length, same = q.seen.length - like
  return [same && `Same question in ${plural(same, 'paper')}`, like && (same ? `same type in ${like} more` : `Same type in ${plural(like, 'paper')}`)].filter(Boolean).join(', ')
}
const about = q => q.marks ? `${q.topic}, ${plural(q.marks, 'mark')}` : q.topic
const star = '<svg class="star" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1l2.1 4.5 4.9.6-3.6 3.4.9 4.9L8 12l-4.3 2.4.9-4.9L1 6.1l4.9-.6z"/></svg>'
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const count = (id, done) => Object.values(state[id].revise).filter(r => !!r.done === done).length
const SUBJECTS = ['Maths', 'Physics', 'Chemistry']
const subjectOf = p => SUBJECTS.find(t => p.subject.includes(t.slice(0, 4))) || SUBJECTS[0]
const inSubject = t => Object.values(papers).filter(p => subjectOf(p) === t)
const tally = (t, done) => inSubject(t).reduce((n, p) => n + count(p.id, done), 0)

function setStatus(text, bad) {
  const el = $('.status')
  if (el) { el.textContent = text; el.classList.toggle('bad', !!bad) }
}

function save(id) {
  clearTimeout(timers[id])
  setStatus('Saving…')
  timers[id] = setTimeout(async () => {
    delete timers[id]
    try {
      await store.put('state', id, JSON.parse(JSON.stringify(state[id])))
      if (!timers[id]) setStatus('Saved')
    } catch {
      setStatus('Not saved. Your iPad may be full.', true)
      if (!timers[id]) timers[id] = setTimeout(() => save(id), 3000)
    }
  }, 250)
}

addEventListener('beforeunload', e => { if (Object.keys(timers).length) e.preventDefault() })

function solution(p, q) {
  const parts = q.parts.map((x, i) => `${x.label ? `<div class="or">${x.label}</div>` : ''}<div class="ans"><b>Answer</b>${x.ans}</div>${x.body}`).join('')
  const yours = q.yours ? `<div class="yours"><strong>About what you wrote</strong>${q.yours}</div>` : ''
  const note = q.note ? `<div class="note"><strong>About the question</strong>${q.note}</div>` : ''
  const seen = q.seen ? `<div class="seen"><strong>${q.star ? star : ''}${asked(q)}</strong><ul>${q.seen.map(s => `<li>${s}</li>`).join('')}</ul></div>` : ''
  return `<div class="sol">${note}${parts}${yours}${seen}<label class="mine">My note<textarea data-note="${p.id}:${q.n}" placeholder="What to remember next time">${esc(state[p.id].notes[q.n] || '')}</textarea></label></div>`
}

const pieces = q => [...q.box.map(b => ({ page: q.page, box: b, area: q.area })), ...(q.more || [])]

function toggleRevise(id, n) {
  const r = state[id].revise
  if (r[n] && !r[n].done) delete r[n]
  else r[n] = { at: new Date().toISOString(), done: false }
  save(id)
  paintMarks()
}

function paintMarks() {
  if (!paper) return
  const r = state[paper.id].revise
  document.querySelectorAll('.tag').forEach(t => {
    const on = !!r[t.dataset.n] && !r[t.dataset.n].done
    t.classList.toggle('saved', on)
    t.lastElementChild.setAttribute('aria-pressed', on)
  })
  document.querySelectorAll('.hit').forEach(h => h.classList.toggle('on', !panel.hidden && +h.dataset.n === current))
  const b = $('#revise')
  if (b) {
    const on = !!r[current] && !r[current].done
    b.classList.toggle('on', on)
    b.classList.toggle('saved', on)
    b.setAttribute('aria-pressed', on)
    b.innerHTML = mark + (on ? 'In Revise' : 'Revise')
  }
  const c = $('#count')
  if (c) c.textContent = `${subjectOf(paper)} notebook (${tally(subjectOf(paper), false)})`
  menu.querySelectorAll('[data-jump]').forEach(b => {
    b.classList.toggle('saved', !!r[b.dataset.jump] && !r[b.dataset.jump].done)
    b.classList.toggle('now', +b.dataset.jump === current)
  })
  if (menuFilter === 'revise') filterMenu()
}

function holdPlace(n, change) {
  const at = n ? view.querySelector(`.tag[data-n="${n}"]`) : [...view.querySelectorAll('.page')].find(p => p.getBoundingClientRect().bottom > innerHeight / 2)
  if (!at) return change()
  const spot = () => { const b = at.getBoundingClientRect(); return n ? b.top : b.top + b.height * share }
  const box = at.getBoundingClientRect(), share = (innerHeight / 2 - box.top) / box.height, before = spot()
  change()
  scrollBy({ top: spot() - before, behavior: 'instant' })
}

const openQ = n => holdPlace(n, () => fillPanel(n))
const closeQ = () => { const n = current; holdPlace(n && inView(n) ? n : 0, hidePanel) }
const inView = n => { const b = view.querySelector(`.tag[data-n="${n}"]`)?.getBoundingClientRect(); return b && b.bottom > 0 && b.top < innerHeight }

function fillPanel(n) {
  const q = paper.questions[n - 1]
  if (!q) return
  current = n
  panel.innerHTML = `<div class="phead"><h2>${q.label || `Question ${n}`}${q.star ? star : ''}</h2>
    <button class="btn" id="revise"></button>
    <button class="btn" data-go="${n - 1}" ${n === 1 ? 'disabled' : ''}>Prev</button>
    <button class="btn" data-go="${n + 1}" ${n === paper.questions.length ? 'disabled' : ''}>Next</button>
    <button class="btn" id="close">Close</button></div>
    <p class="meta">${about(q)}</p>${solution(paper, q)}`
  math(panel)
  panel.hidden = false
  panel.scrollTop = 0
  document.body.classList.add('open')
  hideTip()
  if (innerWidth < 1700 && menuOn) { menuBack = innerWidth >= 1100; setMenu(false) }
  paintMarks()
}

function hidePanel() {
  panel.hidden = true
  current = null
  document.body.classList.remove('open')
  if (menuBack) { menuBack = false; setMenu(true) }
  paintMarks()
}

function reveal(n) {
  const hits = document.querySelectorAll(`.hit[data-n="${n}"]`)
  const h = [...hits].find(x => { const r = x.getBoundingClientRect(); return r.bottom > bar.offsetHeight + 40 && r.top < innerHeight * .8 }) || hits[0]
  if (!h) return
  const top = h.getBoundingClientRect().top - bar.offsetHeight - 40
  scrollBy({ top, behavior: Math.abs(top) > innerHeight * 3 || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}

function drawInk(canvas, strokes) {
  const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 2)
  if (!w) return
  if (canvas.width !== Math.round(w * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d) }
  const g = canvas.getContext('2d')
  g.setTransform(d, 0, 0, d, 0, 0)
  g.clearRect(0, 0, w, h)
  strokesOn(g, w, strokes)
}

function strokesOn(g, w, strokes) {
  g.lineCap = g.lineJoin = 'round'
  for (const s of strokes || []) {
    g.globalAlpha = s.t === 'hl' ? .32 : 1
    g.strokeStyle = s.c
    g.lineWidth = Math.max(1, s.w * w)
    g.beginPath()
    g.moveTo(s.p[0] * w, s.p[1] * w)
    if (s.p.length === 2) g.lineTo(s.p[0] * w + .1, s.p[1] * w)
    for (let i = 2; i < s.p.length - 2; i += 2) {
      g.quadraticCurveTo(s.p[i] * w, s.p[i + 1] * w, (s.p[i] + s.p[i + 2]) / 2 * w, (s.p[i + 1] + s.p[i + 3]) / 2 * w)
    }
    if (s.p.length > 2) g.lineTo(s.p.at(-2) * w, s.p.at(-1) * w)
    g.stroke()
  }
}

const redraw = () => document.querySelectorAll('canvas').forEach(c => {
  if (c.dataset.near) drawInk(c, state[c.dataset.id].ink[c.dataset.page])
  else c.width = c.height = 0
})
const nearby = new IntersectionObserver(list => {
  for (const { target: c, isIntersecting } of list) {
    if (isIntersecting) { c.dataset.near = 1; drawInk(c, state[c.dataset.id].ink[c.dataset.page]) }
    else { delete c.dataset.near; c.width = c.height = 0 }
  }
}, { rootMargin: '100% 0px' })
const watchInk = () => { watchPics(); nearby.disconnect(); view.querySelectorAll('canvas').forEach(c => nearby.observe(c)) }

function near(s, x, y) {
  const r = .008 + s.w / 2
  for (let i = 0; i < s.p.length; i += 2) {
    const ax = s.p[i], ay = s.p[i + 1], bx = s.p[i + 2] ?? ax, by = s.p[i + 3] ?? ay
    const len = (bx - ax) ** 2 + (by - ay) ** 2
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len)) : 0
    if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) < r) return true
  }
  return false
}

function bindInk(canvas) {
  const id = canvas.dataset.id, pg = canvas.dataset.page, ink = state[id].ink
  let stroke = null, before = null, active = null, lastY = 0
  const at = e => {
    const b = canvas.getBoundingClientRect()
    return [+((e.clientX - b.left) / b.width).toFixed(4), +((e.clientY - b.top) / b.width).toFixed(4)]
  }
  const erase = e => {
    const [x, y] = at(e)
    ink[pg] = ink[pg].filter(s => !near(s, x, y))
  }
  canvas.addEventListener('pointerdown', e => {
    if (!drawing || active !== null || e.button > 0) return
    if (e.pointerType === 'pen') stylus = true
    active = e.pointerId
    canvas.setPointerCapture(active)
    lastY = e.clientY
    if (stylus && e.pointerType === 'touch') return
    before = [...(ink[pg] ||= [])]
    if (tool === 'erase') erase(e)
    else ink[pg].push(stroke = { t: tool, c: tool === 'hl' ? '#f2b600' : color, w: tool === 'hl' ? .018 : .0024, p: at(e) })
    drawInk(canvas, ink[pg])
  })
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== active) return
    if (!before) { scrollBy(0, lastY - e.clientY); lastY = e.clientY; return }
    for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      if (stroke) stroke.p.push(...at(c))
      else erase(c)
    }
    drawInk(canvas, ink[pg])
  })
  const end = e => {
    if (e.pointerId !== active) return
    active = null
    if (before && (stroke || before.length !== ink[pg].length)) {
      history.push({ pg, before })
      save(id)
      paintTools()
    }
    stroke = before = null
  }
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)
}

function undo() {
  const h = history.pop()
  if (!h) return
  state[paper.id].ink[h.pg] = h.before
  redraw()
  save(paper.id)
  paintTools()
}

function paintTools() {
  const t = $('.tools')
  if (!t) return
  document.body.classList.toggle('drawing', drawing)
  t.innerHTML = `<button class="btn ${drawing ? 'on' : ''}" id="draw" aria-pressed="${drawing}">${drawing ? 'Done writing' : 'Annotate'}</button>` + (drawing ? Object.entries(TOOLS).map(([k, v]) => `<button class="btn ${tool === k ? 'on' : ''}" data-tool="${k}" aria-pressed="${tool === k}">${v}</button>`).join('')
    + (tool === 'pen' ? COLORS.map((c, i) => `<button class="dot ${c === color ? 'on' : ''}" data-color="${c}" style="background:${c}" aria-label="${['Blue', 'Red', 'Green', 'Black'][i]} pen" aria-pressed="${c === color}"></button>`).join('') : '')
    + `<button class="btn" id="undo" ${history.length ? '' : 'disabled'}>Undo</button>` : '')
  document.documentElement.style.setProperty('--top', bar.offsetHeight + 'px')
}

function showPaper(id, n) {
  paper = papers[id]
  bar.innerHTML = `<a class="btn" href="#/">All papers</a>${paper.kind ? '<button class="btn" id="contents" aria-expanded="false" aria-controls="menu">Contents</button>' : ''}<h1>${esc(paper.title)}</h1><span class="status" role="status"></span><span class="gap"></span><div class="tools"></div><a class="btn" id="count" href="#/revise/${subjectOf(paper)}"></a>`
  view.innerHTML = paper.pages.map((p, i) => `<section class="page" aria-label="Page ${i + 1}">
    <img data-pic="${p.src}" src="${BLANK}" style="aspect-ratio:${p.w}/${p.h}" width="${p.w}" height="${p.h}" alt="Page ${i + 1} of ${esc(paper.title)}" draggable="false">
    ${paper.questions.filter(q => q.page === i).map(q => {
      const own = q.box.at(-1)
      return `<button class="hit" data-n="${q.n}" tabindex="-1" aria-hidden="true" style="top:${own[0] * 100}%;height:${(own[1] - own[0]) * 100}%${q.area ? `;left:${q.area[0] * 100}%;width:${(q.area[1] - q.area[0]) * 100}%` : ''}"></button>`
    }).join('')}${paper.group ? paper.questions.flatMap(q => (q.more || []).filter(m => m.page === i).map(m => `<button class="hit" data-n="${q.n}" tabindex="-1" aria-hidden="true" style="top:${m.box[0] * 100}%;height:${(m.box[1] - m.box[0]) * 100}%;left:${m.area[0] * 100}%;width:${(m.area[1] - m.area[0]) * 100}%"></button>`)).join('') : ''}
    <canvas data-id="${id}" data-page="${i}"></canvas>
    ${paper.questions.filter(q => q.page === i).map(q => `<div class="tag" data-n="${q.n}" style="left:${q.btn[0] * 100}%;top:${q.btn[1] * 100}%${q.wide ? `;width:${q.wide * 100}%` : ''}"><button data-open="${q.n}" ${q.label ? `aria-label="${q.label} solution${q.star ? ', asked often' : ''}"` : ''}>${q.star ? star : ''}${q.text || `Q${q.n} Solution`}</button><button data-revise="${q.n}" aria-label="Revise ${q.label || `question ${q.n}`}" title="Add to Revise">${mark}</button></div>`).join('')}
  </section>`).join('')
  view.classList.toggle('book', !!(paper.kind || paper.group))
  view.querySelectorAll('canvas').forEach(bindInk)
  watchInk()
  if (paper.kind) buildMenu()
  paintTools()
  paintMarks()
  requestAnimationFrame(() => { redraw(); if (n) { openQ(n); requestAnimationFrame(() => reveal(n)) } })
}

function crop(p, q) {
  return (q.lead ? `<p class="lead">${q.lead}</p>` : '') + pieces(q).map(({ page, box: [a, b], area }) => {
    const pg = p.pages[page], [l, r] = area || [0, 1], w = r - l
    return `<div class="crop" style="aspect-ratio:${pg.w * w}/${pg.h * (b - a)}${area ? `;width:${w * 100}%` : ''}"><div style="aspect-ratio:${pg.w}/${pg.h};width:${100 / w}%;transform:translate(${-l * 100}%,${-a * 100}%)"><img data-pic="${pg.src}" src="${BLANK}" style="aspect-ratio:${pg.w}/${pg.h}" alt="${name(q)} from ${esc(p.title)}"><canvas data-id="${p.id}" data-page="${page}"></canvas></div></div>`
  }).join('')
}

const menu = $('#menu'), tip = $('#tip')
let menuOn = false, menuBack = false, menuFilter = 'all', menuTopic = '', starts = []

function setMenu(on) {
  menuOn = on
  menu.hidden = !on
  document.body.classList.toggle('menu', on)
  $('#contents')?.setAttribute('aria-expanded', on)
  $('#contents')?.classList.toggle('on', on)
  if (on) markSection()
}

function buildMenu() {
  const groups = [], topics = {}
  for (const q of paper.questions) {
    if (groups.at(-1)?.name !== q.section) groups.push({ name: q.section, list: [] })
    groups.at(-1).list.push(q)
    for (const t of q.topic.split(', ')) topics[t] = (topics[t] || 0) + 1
  }
  starts = groups.map(g => g.list[0].n)
  menuFilter = 'all'
  menuTopic = ''
  const hot = paper.questions.filter(q => q.star).length
  menu.innerHTML = `<div class="mhead"><div class="seg" role="group" aria-label="Show">${[['all', 'All'], ['star', `${star}Asked often (${hot})`], ['revise', 'Revise']].map(([k, t]) => `<button data-filter="${k}" aria-pressed="${k === 'all'}">${t}</button>`).join('')}</div>
    <select id="topic" aria-label="Topic"><option value="">All topics</option>${Object.entries(topics).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<option value="${esc(t)}">${esc(t)} (${n})</option>`).join('')}</select></div>
    ${groups.map(g => {
      const ex = g.list[0].label.startsWith('Example'), [head, sub] = g.name.split(': ')
      const nums = g.list.map(q => q.label.match(/(\d+)$/)[1])
      return `<section data-start="${g.list[0].n}"><button class="mtitle" data-scroll="${g.list[0].n}"><strong>${ex && nums.length === 1 ? head.slice(0, -1) : head}${ex ? ` ${nums[0]}${nums.length > 1 ? ` to ${nums.at(-1)}` : ''}` : ''}</strong>${sub ? `<small>${sub}</small>` : ''}</button><div class="nums">${g.list.map((q, i) => `<button data-jump="${q.n}" class="${q.star ? 'hot' : ''}" aria-label="${q.label}${q.star ? ', asked often' : ''}">${nums[i]}</button>`).join('')}</div></section>`
    }).join('')}<p class="none" hidden>No questions match.</p>`
  math(menu)
  setMenu(innerWidth >= 1100)
}

function filterMenu() {
  const r = state[paper.id].revise
  let any = false
  menu.querySelectorAll('[data-jump]').forEach(b => {
    const q = paper.questions[b.dataset.jump - 1]
    b.hidden = !((menuFilter === 'all' || (menuFilter === 'star' ? q.star : r[q.n] && !r[q.n].done)) && (!menuTopic || q.topic.split(', ').includes(menuTopic)))
    any ||= !b.hidden
  })
  menu.querySelectorAll('section').forEach(s => { s.hidden = !s.querySelector('[data-jump]:not([hidden])') })
  menu.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.filter === menuFilter))
  menu.querySelector('.none').hidden = any
}

function markSection() {
  if (!menuOn || !paper?.kind) return
  let now = starts[0]
  for (const n of starts) if (view.querySelector(`.hit[data-n="${n}"]`).getBoundingClientRect().top < innerHeight * .6) now = n
  menu.querySelectorAll('section').forEach(s => {
    const on = +s.dataset.start === now
    if (on && !s.classList.contains('here')) s.scrollIntoView({ block: 'nearest' })
    s.classList.toggle('here', on)
  })
}

function hideTip() { tip.hidden = true }

function showTip(n, at) {
  const q = paper?.questions[n - 1]
  if (!q || !paper.kind || drawing) return
  tip.innerHTML = `<b>${q.label}</b><div class="pills">${q.topic.split(', ').map(t => `<span>${t}</span>`).join('')}</div>${q.seen ? `<p>${q.star ? star : ''}${asked(q)}</p><p class="years">${[...new Set(q.seen.map(s => (s.startsWith('CBSE') ? 'Sample ' : s.startsWith('School') ? 'School ' : 'Board ') + s.match(/\d{4}(-\d\d)?/)[0]))].join(', ')}</p>` : ''}`
  tip.hidden = false
  const b = at.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight
  const own = at.dataset.jump ? b : view.querySelector(`.hit[data-n="${n}"]`).getBoundingClientRect()
  const low = Math.max(b.bottom, own.bottom) + 6, high = Math.min(b.top, own.top) - h - 6
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, b.left + b.width / 2 - w / 2)) + 'px'
  tip.style.top = (low + h < innerHeight ? low : high > bar.offsetHeight ? high : b.bottom + 8) + 'px'
}

function showRevise() {
  bar.innerHTML = `<a class="btn" href="#/">All papers</a><h1>${book} notebook</h1><span class="status" role="status"></span><span class="gap"></span><div class="seg" role="group" aria-label="Notebook">${SUBJECTS.map(t => `<button data-book="${t}" aria-pressed="${t === book}">${t} (${tally(t, false)})</button>`).join('')}</div><button class="btn ${tab === 'todo' ? 'on' : ''}" data-tab="todo">To revise</button><button class="btn ${tab === 'done' ? 'on' : ''}" data-tab="done">Got it</button>`
  const groups = inSubject(book).map(p => {
    const list = p.questions.filter(q => state[p.id].revise[q.n] && !!state[p.id].revise[q.n].done === (tab === 'done'))
    return list.length ? `<h3 class="group">${esc(p.title)}, ${plural(list.length, 'question')}</h3>` + list.map(q => `<article class="card">${crop(p, q)}
      <div class="cfoot"><span>${name(q)}, ${about(q)}</span>
      <button class="btn" data-show="${p.id}:${q.n}" aria-expanded="false">Show solution</button>
      <button class="btn" data-done="${p.id}:${q.n}">${tab === 'todo' ? 'Got it' : 'Revise again'}</button>
      <a class="btn" href="#/p/${p.id}/${q.n}">Open in paper</a></div><div class="slot"></div></article>`).join('') : ''
  }).join('')
  view.innerHTML = `<div class="wrap">${groups || `<p class="empty">${tab === 'todo' ? `Nothing to revise in ${book} yet. Open a ${book} chapter and tap the bookmark next to any question.` : `${book} questions you mark “Got it” will move here.`}</p>`}</div>`
  view.querySelectorAll('.lead').forEach(math)
  watchInk()
}

function showHome() {
  const all = Object.values(papers), subjects = ['Maths', 'Physics', 'Chemistry'].map(t => [t, all.filter(p => p.kind && p.subject.endsWith(t))]).filter(([, list]) => list.length)
  const rows = list => list.map(p => `<a class="row" href="#/p/${p.id}"><div><strong>${esc(p.title)}</strong><small>${p.subject}, ${p.date}, ${plural(p.questions.length, 'question')}</small></div><small>${count(p.id, false)} to revise<span class="have" data-have="${p.id}"></span></small></a>`).join('')
  const pastPapers = list => SUBJECTS.map(t => {
    const mine = list.filter(p => p.group && subjectOf(p) === t), names = [...new Set(mine.map(p => p.group))].sort((a, b) => /^Sample/.test(b) - /^Sample/.test(a) || b.localeCompare(a))
    return mine.length ? `<h2 class="next">${t} papers</h2>${names.map(name => {
      const set = mine.filter(p => p.group === name).sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }))
      return set.length === 1 ? rows(set) : `<details class="group"><summary><strong>${name}</strong><small>${plural(set.length, 'set')}</small></summary>${rows(set)}</details>`
    }).join('')}` : ''
  }).join('')
  bar.innerHTML = `<h1>Elite Notes</h1><span class="status" role="status"></span><span class="gap"></span><a class="btn" href="formulas.html">Formula sheet</a><button class="btn" data-ipad="backup">Back up</button><button class="btn" data-ipad="restore">Restore</button>`
  view.innerHTML = `<div class="wrap"><section id="offline"></section><h2>Revise notebooks</h2><p class="jumps">${SUBJECTS.map(t => `<a class="btn" href="#/revise/${t}">${t} (${tally(t, false)})</a>`).join('')}</p><h2 class="next">Your papers</h2><p class="sub">Tap a question to see its solution. Bookmark the ones to come back to.</p>${subjects.length > 1 ? `<p class="jumps">NCERT: ${subjects.map(([t, list]) => `<button class="btn" data-subject="${t}">${t} (${list.length})</button>`).join('')}</p>` : ''}${rows(all.filter(p => !p.kind && !p.group))}${pastPapers(all)}${subjects.map(([t, list], i) => `<h2 class="next" id="${t}">NCERT ${t}</h2>${i ? '' : `<p class="sub">Every exercise and example, on the original pages. ${star} marks questions that keep coming in papers.</p>`}${rows(list)}`).join('')}</div>`
}

function route() {
  const [, page, id, n] = location.hash.split('/')
  drawing = false
  history = []
  menuBack = false
  closeQ()
  paper = null
  hideTip()
  setMenu(false)
  view.classList.remove('book')
  document.body.classList.remove('drawing')
  scrollTo(0, 0)
  if (page === 'p' && papers[id]) showPaper(id, +n)
  else if (page === 'revise') { book = SUBJECTS.includes(id) ? id : book; showRevise() }
  else { showHome(); paintOffline() }
  document.documentElement.style.setProperty('--top', bar.offsetHeight + 'px')
}

document.addEventListener('click', e => {
  const b = e.target.closest('button')
  if (!b) return
  const d = b.dataset
  if (b.classList.contains('hit')) openQ(+d.n)
  else if (b.id === 'contents') { menuBack = false; holdPlace(0, () => setMenu(!menuOn)) }
  else if (d.subject) document.getElementById(d.subject).scrollIntoView({ block: 'start' })
  else if (d.filter) { menuFilter = d.filter; filterMenu() }
  else if (d.scroll) { if (innerWidth < 1100) setMenu(false); reveal(+d.scroll) }
  else if (d.jump) { openQ(+d.jump); requestAnimationFrame(() => reveal(+d.jump)) }
  else if (d.open) openQ(+d.open)
  else if (d.revise) toggleRevise(paper.id, +d.revise)
  else if (d.go) { openQ(+d.go); reveal(+d.go) }
  else if (b.id === 'revise') toggleRevise(paper.id, current)
  else if (b.id === 'close') closeQ()
  else if (b.id === 'draw') { drawing = !drawing; paintTools() }
  else if (b.id === 'undo') undo()
  else if (d.tool) { tool = d.tool; paintTools() }
  else if (d.color) { color = d.color; paintTools() }
  else if (d.book) location.hash = `#/revise/${d.book}`
  else if (d.tab) { tab = d.tab; showRevise() }
  else if (d.show) {
    const [id, n] = d.show.split(':'), slot = b.closest('.card').querySelector('.slot')
    const open = !slot.innerHTML
    slot.innerHTML = open ? solution(papers[id], papers[id].questions[n - 1]) : ''
    if (open) { math(slot.firstElementChild) }
    b.textContent = open ? 'Hide solution' : 'Show solution'
    b.setAttribute('aria-expanded', open)
  } else if (d.done) {
    const [id, n] = d.done.split(':')
    state[id].revise[n].done = tab === 'todo'
    save(id)
    const y = scrollY
    showRevise()
    scrollTo(0, y)
  }
})

document.addEventListener('input', e => {
  const key = e.target.dataset.note
  if (!key) return
  const [id, n] = key.split(':')
  if (e.target.value.trim()) state[id].notes[n] = e.target.value
  else delete state[id].notes[n]
  save(id)
})

document.addEventListener('keydown', e => {
  if (e.target.tagName === 'TEXTAREA') return
  if (e.key === 'Escape') { if (drawing) { drawing = false; paintTools() } else closeQ() }
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && drawing) { e.preventDefault(); undo() }
})

document.addEventListener('change', e => {
  if (e.target.id === 'topic') { menuTopic = e.target.value; filterMenu() }
})

const tipFor = e => {
  const b = e.target.closest?.('.hit, .tag, [data-jump]')
  if (!b) return hideTip()
  const n = b.dataset.n || b.dataset.jump
  showTip(+n, b.classList.contains('hit') ? view.querySelector(`.tag[data-n="${n}"]`) : b)
}
document.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') tipFor(e) })
document.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) tipFor(e) })
let ticking = false
addEventListener('scroll', () => {
  hideTip()
  if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; markSection() }) }
}, { passive: true })

new ResizeObserver(redraw).observe(view)
addEventListener('hashchange', route)

