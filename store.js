const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
const store = (() => {
  let opened
  const db = () => opened ||= new Promise((ok, no) => {
    const r = indexedDB.open('elite-notes', 1)
    r.onupgradeneeded = () => ['meta', 'state', 'pics'].forEach(n => r.result.createObjectStore(n))
    r.onsuccess = () => { r.result.onclose = () => { opened = null }; ok(r.result) }
    r.onerror = () => { opened = null; no(r.error) }
  })
  const run = async (name, mode, act) => {
    const t = (await db()).transaction(name, mode), r = act(t.objectStore(name))
    return new Promise((ok, no) => {
      t.oncomplete = () => ok(r?.result)
      t.onerror = t.onabort = () => no(t.error || new Error('storage'))
    })
  }
  return {
    get: (name, key) => run(name, 'readonly', s => s.get(key)),
    keys: name => run(name, 'readonly', s => s.getAllKeys()),
    put: (name, key, value) => run(name, 'readwrite', s => s.put(value, key)),
    many: (name, list, clear) => run(name, 'readwrite', s => { if (clear) s.clear(); for (const [k, v] of list) s.put(v, k) })
  }
})()

let key = null, packs = {}
const have = new Set(), coming = {}, urls = new Map()

const open = async (name, buffer) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: buffer.slice(0, 12), additionalData: new TextEncoder().encode(name) }, key, buffer.slice(12))

async function fetchPack(name, file) {
  const r = await fetch(`packs/${file}.bin`)
  if (!r.ok) throw new Error('offline')
  return open(name, await r.arrayBuffer())
}

const fresh = id => have.has(`${id}@${packs[id].file}`)

function download(id) {
  return coming[id] ||= (async () => {
    try {
      const data = await fetchPack(id, packs[id].file), head = new DataView(data), n = head.getUint32(0, true)
      const list = []
      for (let i = 0, at = 4 + 4 * n; i < n; i++) {
        const size = head.getUint32(4 + 4 * i, true)
        list.push([`${id}/${i}`, data.slice(at, at + size)])
        at += size
      }
      const done = { ...(await store.get('meta', 'have')), [id]: packs[id].file }
      await store.many('pics', list)
      await store.put('meta', 'have', done)
      have.add(`${id}@${packs[id].file}`)
    } finally { delete coming[id] }
  })()
}

async function fillPic(img) {
  const src = img.dataset.pic, id = src.split('/')[0]
  try {
    let data = await store.get('pics', src)
    if (!data) { await queue(id); data = await store.get('pics', src) }
    if (!img.isConnected || !img.dataset.near) return
    const old = urls.get(img), url = URL.createObjectURL(new Blob([data], { type: 'image/webp' }))
    if (old) URL.revokeObjectURL(old)
    urls.set(img, url)
    img.src = url
    img.classList.remove('gone')
  } catch { if (img.isConnected) img.classList.add('gone') }
}

function dropPic(img) {
  const url = urls.get(img)
  if (url) { URL.revokeObjectURL(url); urls.delete(img) }
  img.src = BLANK
}

const picSeen = new IntersectionObserver(list => {
  for (const { target: t, isIntersecting: on } of list) {
    if (on) { if (!t.dataset.near) { t.dataset.near = 1; fillPic(t) } }
    else if (t.dataset.near) { delete t.dataset.near; dropPic(t) }
  }
}, { rootMargin: '200% 0px' })

function watchPics() {
  picSeen.disconnect()
  for (const [img, url] of urls) if (!img.isConnected) { URL.revokeObjectURL(url); urls.delete(img) }
  document.querySelectorAll('img[data-pic]').forEach(i => picSeen.observe(i))
}

addEventListener('online', () => document.querySelectorAll('img.gone[data-near]').forEach(fillPic))

let line = Promise.resolve()
const queue = id => line = line.catch(() => {}).then(() => fresh(id) ? null : download(id))
