const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone
const mb = list => Math.max(1, Math.round(list.reduce((n, id) => n + packs[id].size, 0) / 1048576))
const missing = t => Object.values(papers).filter(p => (!t || subjectOf(p) === t) && !fresh(p.id)).map(p => p.id)
let job = null, trouble = ''

function paintOffline() {
  document.querySelectorAll('[data-have]').forEach(s => { s.textContent = fresh(s.dataset.have) ? 'On this iPad' : 'Needs internet' })
  const box = $('#offline')
  if (!box) return
  const left = missing()
  if (job) box.innerHTML = `<h2>Downloading ${job.name}</h2><progress max="${job.total}" value="${job.done}"></progress><p class="sub">${job.done} of ${plural(job.total, 'paper')}. Keep this screen open.</p><button class="btn" data-ipad="stop">Stop</button>`
  else if (left.length) box.innerHTML = `<h2>Download for coaching</h2><p class="sub">Do this on Wi-Fi at home. After that, everything opens without internet.</p><p class="jumps"><button class="btn on" data-get="">Everything (${mb(left)} MB)</button>${SUBJECTS.map(t => [t, missing(t)]).filter(([, l]) => l.length).map(([t, l]) => `<button class="btn" data-get="${t}">${t} (${mb(l)} MB)</button>`).join('')}</p>`
  else box.innerHTML = '<p class="ready">Everything is on this iPad. It works without internet.</p>'
  if (trouble) box.insertAdjacentHTML('beforeend', `<p class="bad" role="alert">${esc(trouble)}</p>`)
}

async function getAll(t) {
  const list = missing(t), mine = job = { name: t || 'everything', total: list.length, done: 0 }
  trouble = ''
  paintOffline()
  let lock = null
  try { lock = await navigator.wakeLock?.request('screen') } catch {}
  try {
    for (const id of list) {
      if (job !== mine) break
      await queue(id)
      mine.done++
      if (job === mine) paintOffline()
    }
  } catch (e) { trouble = e?.name === 'QuotaExceededError' ? 'Your iPad is out of space. Free some up, then try again.' : 'The download stopped. Check your internet and tap again. It carries on from where it was.' }
  lock?.release().catch(() => {})
  if (job === mine) job = null
  paintOffline()
}

async function backup() {
  const file = new File([JSON.stringify({ app: 'elite-notes', at: new Date().toISOString(), state })], `elite-notes-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {})
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

function restore() {
  const f = document.createElement('input')
  f.type = 'file'
  f.accept = '.json,application/json'
  f.onchange = async () => {
    try {
      const b = JSON.parse(await f.files[0].text())
      if (b.app !== 'elite-notes') throw 0
      const list = Object.entries(b.state).filter(([id, s]) => papers[id] && s.revise && s.notes && s.ink)
      if (!confirm(`Replace the bookmarks, notes and pen marks on this iPad with the backup from ${new Date(b.at).toLocaleString()}?`)) return
      await store.many('state', list)
      for (const [id, s] of list) state[id] = s
      route()
      setStatus('Backup restored')
    } catch { setStatus('That file is not an Elite Notes backup.', true) }
  }
  f.click()
}

document.addEventListener('click', e => {
  const d = e.target.closest('button')?.dataset
  if (!d) return
  if ('get' in d) getAll(d.get)
  else if (d.ipad === 'stop') { job = null; paintOffline() }
  else if (d.ipad === 'backup') backup()
  else if (d.ipad === 'restore') restore()
})

async function load(lib) {
  packs = lib.packs
  for (const [id, f] of Object.entries(await store.get('meta', 'have') || {})) have.add(`${id}@${f}`)
  const saved = new Map(await Promise.all((await store.keys('state')).map(async id => [id, await store.get('state', id)])))
  for (const [id, p] of Object.entries(lib.papers)) {
    state[id] = saved.get(id) || lib.state[id] || { revise: {}, notes: {}, ink: {} }
    papers[id] = p
  }
}

const unzip = async data => JSON.parse(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text())

async function update() {
  const v = await (await fetch('version.json', { cache: 'no-store' })).json()
  if (v.library.file === await store.get('meta', 'version')) return null
  const data = await fetchPack('library', v.library.file)
  await store.many('meta', [['library', data], ['version', v.library.file]])
  return unzip(data)
}

function lockScreen(message = '') {
  bar.innerHTML = '<h1>Elite Notes</h1>'
  view.innerHTML = `<div class="wrap gate">${standalone ? `<h2>Enter your code</h2><form id="gate"><input name="code" aria-label="Code" placeholder="xxxx-xxxx-xxxx-xxxx" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false"><button class="btn on">Open</button></form><p class="bad" role="alert">${message}</p>` : `<h2>Add this to your Home Screen first</h2><p>Tap the Share button in Safari, then <strong>Add to Home Screen</strong>. Open Elite Notes from there and enter your code.</p><p class="sub">Notes made here in Safari would not show up in the Home Screen app.</p><button class="btn" id="anyway">Use it here anyway</button>`}</div>`
  $('#anyway')?.addEventListener('click', () => { view.innerHTML = '<div class="wrap gate"><h2>Enter your code</h2><form id="gate"><input name="code" aria-label="Code" placeholder="xxxx-xxxx-xxxx-xxxx" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false"><button class="btn on">Open</button></form><p class="bad" role="alert"></p></div>' })
}

document.addEventListener('submit', async e => {
  if (e.target.id !== 'gate') return
  e.preventDefault()
  const say = view.querySelector('.bad'), b = e.target.querySelector('button')
  b.disabled = true
  say.textContent = ''
  try {
    const v = await (await fetch('version.json', { cache: 'no-store' })).json()
    const code = new TextEncoder().encode(e.target.code.value.toLowerCase().replace(/[^a-z0-9]/g, '')), salt = Uint8Array.from(v.salt.match(/../g), h => parseInt(h, 16))
    key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 300000 }, await crypto.subtle.importKey('raw', code, 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    const lib = await update() || await unzip(await store.get('meta', 'library'))
    await store.put('meta', 'key', key)
    navigator.storage?.persist?.()
    await load(lib)
    route()
  } catch (x) {
    say.textContent = x?.name === 'OperationError' ? 'That code is not right.' : 'Could not load your papers. Check your internet and try again.'
    b.disabled = false
  }
})

;(async () => {
  navigator.serviceWorker?.register('sw.js')
  key = await store.get('meta', 'key').catch(() => null)
  const saved = key && await store.get('meta', 'library')
  if (!saved) return lockScreen()
  await load(await unzip(saved))
  route()
  if (navigator.onLine) update().then(lib => { if (lib) { $('#offline')?.insertAdjacentHTML('beforeend', '<p class="ready">New papers are ready. Close the app and open it again to see them.</p>') } }).catch(() => {})
})()
