const { chromium } = require('playwright-core')
const { spawn } = require('node:child_process')
const http = require('node:http'),
  path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const { setTimeout: sleep } = require('node:timers/promises')

const crypto = require('crypto')
const companion = process.argv.includes('--companion') ? require('./companion-smoke.cjs') : null
const discovery = process.argv.includes('--discovery') ? require('./discovery-smoke.cjs') : null
const requests = [],
  writes = [],
  covers = []
const albumNames = [
  'Afterglow',
  'Soft Static',
  'Still Water',
  'Halation',
  'In Bloom',
  'Alpine',
  'Solstice',
  'Velvet',
  'Transit',
]
const artists = [
  'Pale Coast',
  'Loft',
  'Nori',
  'June Park',
  'Oriel',
  'Tern',
  'Miro',
  'Aster',
  'Rowan',
]
const titles = [
  'Low Tide',
  'Blue Hour',
  'Northbound',
  'Fading Light',
  'Lake Effect',
  'Halcyon',
  'Silver Lining',
  'Late Summer',
  'Another Day',
  'Night Swim',
  'Daybreak',
  'Cold Light',
]
const albums = albumNames.map((name, i) => ({
  id: 'a' + i,
  name,
  artist: artists[i],
  coverArt: String(i),
  songCount: 1,
}))
const tracks = titles.map((title, i) => ({
  id: 't' + i,
  title,
  album: albumNames[i % 9],
  albumId: 'a' + (i % 9),
  artist: artists[i % 9],
  coverArt: String(i % 9),
  duration: 206 + i * 11,
  suffix: 'flac',
  track: i + 1,
}))
const all = new Map(),
  ids = (...a) => a.map((i) => 't' + i)
let count = 0,
  revision = 0,
  failNext = '',
  auth = 'key'
function make(name, art, order, other = {}) {
  const playlist = {
    name,
    id: 'p' + ++count,
    coverArt: String(art),
    owner: 'june',
    public: false,
    changed: '' + ++revision,
    comment: '',
    order,
    ...other,
  }
  all.set(playlist.id, playlist)
  return playlist
}
const focus = make('Late shift', 7, ids(8, 0, 3, 2, 7, 6, 1, 11, 10, 9), {
  comment: 'Warm synths and soft guitars for the last train home.',
})
make('First light', 0, ids(1, 2, 3, 0, 6, 7), { public: true })
make('Almost autumn', 4, ids(4, 5, 6, 8, 7))
make('Still waters', 2, ids(2, 3, 0, 9, 6, 5, 11, 7), {
  owner: 'iris',
  readonly: true,
  public: true,
})
make('On repeat', 6, ids(1, 1, 3, 4, 0), { readonly: true, validUntil: '2026-01-01' })
const empty = make('Field notes', 5, [])
make('Slow Sundays', 1, ids(9, 3, 6, 7))
make('City lights', 8, ids(11, 8, 7, 9, 4, 5))
make(
  'Archive',
  3,
  Array.from({ length: 15000 }, (_, i) => 't' + (i % 12)),
)
const details = (p, items = false) => {
  const { order, ...x } = p
  return {
    ...x,
    songCount: order.length,
    ...(items ? { entry: order.map((id) => tracks[+id.slice(1)]) } : {}),
  }
}
const api = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost'),
    q = u.searchParams,
    name = u.pathname.slice(6).split('.')[0]
  if (discovery && u.pathname.startsWith('/ws/2/')) return discovery.catalog(req, res, u)
  if (discovery && !u.pathname.startsWith('/rest/')) return discovery.artwork(req, res, u, covers)
  requests.push(name)
  const respond = (body = {}) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', ...body } }))
  }
  const fail = (code) => respond({ status: 'failed', error: { code } })
  const valid =
    auth === 'key'
      ? q.get('apiKey') === 'localtest' && !q.has('u')
      : q.get('u') === 'june' &&
        q.get('t') ===
          crypto
            .createHash('md5')
            .update('localtest' + q.get('s'))
            .digest('hex') &&
        !q.has('apiKey')
  if (!valid) return fail(40)
  if (discovery && ['search3', 'getAlbum'].includes(name))
    return discovery.library({name,q,respond,fail,tracks,albums})
  if (companion)
    return companion.respond({ req, res, name, q, respond, covers, album: albums[0], tracks })
  if (req.method === 'POST') {
    assert.ok(req.headers['content-type'].includes('form-urlencoded'))
    let body = ''
    for await (const chunk of req) body += chunk
    const f = new URLSearchParams(body),
      v = (k) => f.get(k)
    writes.push([name, f, auth])
    const target = all.get(v('playlistId') || v('id'))
    if (failNext === name) {
      failNext = ''
      return fail(50)
    }
    if (target?.readonly) return fail(50)
    if (name === 'createPlaylist') {
      const t = target || make(v('name'), 0, [])
      t.order = f.getAll('songId')
      t.changed = String(++revision)
      return respond({ playlist: details(t, true) })
    }
    if (!target) return fail(70)
    if (name === 'deletePlaylist') {
      all.delete(v('id'))
      return respond()
    }
    if (name === 'updatePlaylist') {
      if (f.has('name')) target.name = v('name')
      if (f.has('comment')) target.comment = v('comment')
      if (f.has('public')) target.public = v('public') === 'true'
      const remove = f.getAll('songIndexToRemove').map(Number)
      target.order = target.order
        .filter((_, i) => !remove.includes(i))
        .concat(f.getAll('songIdToAdd'))
      target.changed = String(++revision)
      return respond()
    }
    return fail(0)
  }
  if (name === 'getCoverArt') {
    res.setHeader('Content-Type', 'image/png')
    return res.end(covers[+q.get('id')])
  }
  if (name === 'getPlaylist') {
    const p = all.get(q.get('id'))
    return p ? respond({ playlist: details(p, true) }) : fail(70)
  }
  if (name === 'getPlaylists')
    return respond({ playlists: { playlist: [...all.values()].map((p) => details(p)) } })
  if (name === 'getAlbumList2') return respond({ albumList2: { album: albums } })
  if (name === 'getAlbum')
    return respond({
      album: { ...albums[0], song: tracks.filter((t) => t.albumId === q.get('id')) },
    })
  if (name === 'search3') return respond({ searchResult3: { song: tracks } })
  if (name === 'stream') throw Error('Unexpected stream')
  return respond()
})
// Refuse to automate a production build or use real player credentials.
assert.equal(process.platform, 'win32')
const exe = path.resolve(
  process.env.TEST_EXE || path.join(__dirname, '../src-tauri/target/release/musika.exe'),
)
const bytes = fs.readFileSync(exe)
assert.ok(
  bytes.includes('app.musika.testing02') && !bytes.includes('app.musika.desktop'),
  'Build the QA configuration first.',
)
const output = path.resolve(
  process.env.QA_OUTPUT || (companion ? 'output/companion' : discovery ? 'output/discovery' : 'output/playlists'),
)
fs.mkdirSync(output, { recursive: true })
process.chdir(output)

const opts = {
  windowsHide: true,
  env: {
    ...process.env,
    // Windows can reuse PIDs immediately after a failed run. Never reuse
    // that profile's companion visibility or cached appearance settings.
    WEBVIEW2_USER_DATA_FOLDER: fs.mkdtempSync(path.resolve('test-webview-')),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      '--remote-debugging-port=19473 --remote-debugging-address=127.0.0.1',
  },
}
let child, browser, page
async function run() {
  const portCheck = require('node:net').createServer()
  await new Promise((resolve, reject) => {
    portCheck.once('error', reject)
    portCheck.listen(19473, '127.0.0.1', resolve)
  })
  await new Promise((resolve) => portCheck.close(resolve))
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + api.address().port
  if (discovery) opts.env.MUSIKA_QA_CATALOG_PORT = String(api.address().port)
  child = spawn(exe, [], opts)
  console.log('started', child.pid)
  child.on('exit', (code) => console.log('app exit', code))
  child.stderr.on('data', (b) => console.log(String(b).slice(0, 200)))
  for (let i = 0; i < 130; i++) {
    if (child.exitCode !== null) throw Error('Musika exited at startup')
    try {
      if (!browser)
        browser = await chromium.connectOverCDP('http://127.0.0.1:19473', { timeout: 2500 })
      page = browser
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => p.url().includes('tauri.localhost'))
      if (page) break
    } catch {}
    await sleep(500)
  }
  if (!page) throw Error('App window unavailable')
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => console.log('Page error', e.message))
  page.on('console', (c) => {
    if (c.type() === 'error') console.log('Webview error', c.text().slice(0, 240))
  })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  await btn('Connect').waitFor()
  await page.waitForTimeout(550)
  const artwork = await page.evaluate(async () => {
    const img = new Image()
    img.src = '/sleeves.png'
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 280
    const c = canvas.getContext('2d')
    const size = img.width / 3
    return Array.from({ length: 9 }, (_, i) => {
      c.drawImage(
        img,
        (i % 3) * size + 2,
        Math.floor(i / 3) * size + 2,
        size - 4,
        size - 4,
        0,
        0,
        280,
        280,
      )
      return canvas.toDataURL().split(',')[1]
    })
  })
  covers.push(...artwork.map((x) => Buffer.from(x, 'base64')))
  if (!companion) {
    await btn('Create playlist').click()
    await page.locator('input[type=url]').waitFor()
    await btn('Close dialog').click()
  }
  console.log('Native preview ready', page.url())
  async function login() {
    await btn('Connect').click()
    const form = page.locator('form')
    await form.locator('input[type=url]').fill(url)
    if (auth === 'pass') {
      await btn('Username & password').click()
      await form.getByLabel('Username', { exact: true }).fill('june')
    }
    await form.locator('input[type=password]').fill('localtest')
    await form.locator('input[type=checkbox]').uncheck()
    await form.locator('button[type=submit],.submit').first().click()
    await page.getByTitle('Afterglow · Pale Coast').waitFor()
  }
  if (companion) return companion.run({ page, browser, btn, login, tracks })
  if (discovery) return discovery.run({ page, btn, login, password: () => { auth = 'pass' }, key: () => { auth = 'key' } })
  await login()
  const side = (name) => page.locator('.lists').getByRole('button', { name, exact: true })
  const goto = async (name) => {
    await side(name).click()
    await page.locator('.playlist-overview').waitFor()
    await sleep(110)
  }
  const shot = async (name) => {
    await page.mouse.move(5, 6)
    await sleep(250)
    await page.screenshot({ path: 'playlist04-' + name + '.png' })
  }
  const track = (i) => page.locator('main .track').nth(i)
  const name = (i) => track(i).locator('.track-name')
  const click = async (id, delay = 140) => {
    await btn(id).click()
    await sleep(delay)
  }
  const qs = (s) => page.locator(s)
  const closed = async () => {
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await sleep(250)
  }
  const select = async (i, key = 'Control') => name(i).click({ modifiers: [key] })
  const form = async (n, desc, shared = false) => {
    await page.getByLabel('Playlist name').fill(n)
    await page.getByLabel('Description', { exact: true }).fill(desc)
    await page.getByLabel('Public playlist', { exact: true }).setChecked(shared)
  }
  const status = async () => {
    await page.locator('main .spin').waitFor({ state: 'detached' })
    await sleep(180)
  }
  if (process.argv.includes('--drag')) {
    await goto('Late shift')
    await select(1)
    await select(2, 'Shift')
    const move = async (source, destination) => {
      await destination.scrollIntoViewIfNeeded()
      await source.scrollIntoViewIfNeeded()
      await sleep(120)
      const s = await source.boundingBox(),
        d = await destination.boundingBox()
      const a = page.mouse
      await a.move(s.x + 24, s.y + s.height / 2)
      await a.down()
      await a.move(s.x + 24, s.y + s.height / 2 + 10, { steps: 6 })
      await a.move(d.x + d.width / 2, d.y + d.height * 0.76, { steps: 22 })
      await a.move(d.x + d.width / 2, d.y + d.height * 0.76 + 1)
      await sleep(150)
      await a.up()
      await sleep(470)
    }
    await move(name(1), track(4))
    assert.deepEqual(focus.order.slice(0, 5), ['t8', 't2', 't7', 't0', 't3'])
    await select(1)
    await select(2, 'Shift')
    await move(name(1), side('Field notes'))
    assert.deepEqual(empty.order, ['t2', 't7'])
    await click('Albums')
    await move(page.getByTitle('Afterglow · Pale Coast'), side('Field notes'))
    assert.deepEqual(empty.order, ['t2', 't7', 't0', 't9'])
    await goto('Field notes')
    await click('Queue all')
    await click('Queue')
    await move(name(0), track(2))
    assert.equal(await name(0).locator('strong').textContent(), titles[7])
    assert.deepEqual(empty.order, ['t2', 't7', 't0', 't9'])
    console.log('queue and all drops passed')
    await click('Shuffle')
    const displayed = await qs('main .track strong').allTextContents()
    const shuffled = displayed.map((n) => 't' + titles.indexOf(n))
    assert.equal(shuffled.length, 4)
    await click('Save queue as playlist')
    await form('Shuffled order', '')
    await click('Create')
    await closed()
    assert.deepEqual(all.get('p10').order, shuffled)
    console.log('Shuffled queue order preserved')
    await goto('Late shift')
    await sleep(4650)
    await shot('workspace')
    await select(1)
    await select(2, 'Shift')
    await shot('workspace-selection')
    for (const [width, height] of [
      [780, 540],
      [860, 540],
      [1030, 630],
      [1031, 540],
      [1100, 650],
      [1320, 840],
      [1800, 1040],
    ]) {
      await page.setViewportSize({ width, height })
      await sleep(200)
      const res = await page.evaluate(() => {
        const checks = [
          '.library-head',
          '.selection-bar',
          '.playlist-overview',
          '.playlist-summary',
          '.playlist-overview .actions',
          '.track',
          '.side',
          '.workspace',
        ]
        const overflows = checks
          .map((q) => [q, document.querySelector(q)])
          .filter(([, node]) => node && node.clientWidth + 1 < node.scrollWidth)
          .map(([q, node]) => [q, node.clientWidth, node.scrollWidth])
        return [
          innerWidth,
          innerHeight,
          document.querySelector('.scroll-list')?.clientHeight,
          overflows,
        ]
      })
      console.log('size', JSON.stringify(res))
      assert.deepEqual(res.slice(0, 2), [width, height])
      assert.ok(res[2] > 100)
      assert.deepEqual(res[3], [])
      if (width === 780 || width === 1031) await shot('small' + width)
    }
    await click('Settings')
    await page.getByText('Keep playing in the tray on close').click()
    await btn('Sign out').click()
    await btn('Connect').waitFor()
    await btn('Close')
      .click({ timeout: 5000 })
      .catch(() => {})
    await sleep(1200)
    console.log('Native drag test complete')

    return
  }
  await click('Playlists')
  await page.locator('.album.wide .art img').first().waitFor()
  await shot('catalog')
  await goto('Late shift')
  await shot('detail')
  await select(0)
  await select(2, 'Shift')
  assert.equal(await qs('.track.selected').count(), 3)
  await shot('selection')
  await click('Add selection to playlist')
  await shot('picker')
  await page.getByLabel('Search playlists').fill('Field')
  await qs('.picker-results button').first().click()
  await closed()
  assert.deepEqual(empty.order, focus.order.slice(0, 3))
  await click('Add selection to playlist')
  await qs('.picker-results button').filter({ hasText: 'Field notes' }).click()
  await btn('Skip duplicates').waitFor()
  await sleep(120)
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Skip duplicates')
  await page.keyboard.press('Enter')
  await closed()
  assert.equal(empty.order.length, 3)
  await click('Add selection to playlist')
  await qs('.picker-results button').filter({ hasText: 'Field notes' }).click()
  await click('Add anyway')
  assert.deepEqual(empty.order, [...focus.order.slice(0, 3), ...focus.order.slice(0, 3)])
  console.log('Multi-select, picker, duplicate decisions verified')
  await click('Clear selection')
  const before = [...focus.order]
  await select(0)
  await select(2)
  await click('Move selected down')
  await status()
  assert.deepEqual(focus.order.slice(0, 4), [before[1], before[0], before[3], before[2]])
  await name(1).press('Alt+ArrowUp')
  await status()
  assert.equal(focus.order[0], before[0])
  await name(1).click({ button: 'right' })
  await click('Remove from playlist')
  await status()
  assert.equal(focus.order.length, before.length - 1)
  await click('Edit playlist')
  await form('Late shift redux', 'Revised · test é + &', true)
  await click('Save changes')
  await closed()
  assert.ok(focus.public && focus.name === 'Late shift redux' && focus.comment.endsWith('é + &'))
  await page.locator('main h1').getByText('Late shift redux').waitFor()
  await select(1)
  const total = writes.length
  focus.order.reverse()
  await click('Remove selected from playlist')
  await page.getByText('Playlist changed', { exact: true }).waitFor()
  assert.equal(writes.length, total)
  await click('OK')
  await status()
  assert.equal(await name(0).locator('strong').textContent(), titles[+focus.order[0].slice(1)])
  console.log('Keyboard, context menu, metadata, stale order guard passed')
  await goto('Still waters')
  assert.equal(await btn('Edit playlist').count(), 0)
  await goto('Archive')
  assert.ok((await qs('main .track').count()) < 50)
  await select(0)
  await click('Move selected down', 640)
  await status()
  assert.equal(all.get('p9').order[0], 't1')
  console.log('15k order POST and read-only OK')
  await click('Create playlist')
  await form('Blue hour', 'A walk by the river after sunset.')
  assert.equal(await page.getByLabel('Public playlist', { exact: true }).isChecked(), false)
  await shot('create')
  await click('Create')
  await closed()
  const created = all.get('p10')
  assert.equal(created.name, 'Blue hour')
  assert.equal(created.comment, 'A walk by the river after sunset.')
  assert.equal(created.order.length, 0)
  await click('Albums')
  await btn('Add Afterglow to playlist').click()
  await qs('.picker-results button').filter({ hasText: 'Blue hour' }).click()
  await closed()
  assert.deepEqual(created.order, ['t0', 't9'])
  await goto('Blue hour')
  await click('Queue all')
  await click('Queue')
  await name(0).waitFor()
  await click('Save queue as playlist')
  await form('Saved queue', '', true)
  await click('Create')
  await closed()
  assert.deepEqual(all.get('p11').order, created.order)
  await click('Delete playlist')
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Cancel')
  await click('Cancel')
  assert.ok(all.has('p11'))
  await click('Delete playlist')
  await click('Delete')
  await closed()
  assert.ok(!all.has('p11'))
  await click('Queue')
  assert.equal(await qs('main .track').count(), 2)
  await click('Now Playing')
  await page.locator('.focus-meta [aria-label="Add to playlist"]').click()
  await click('Create new playlist')
  await form('Partial success', 'Metadata fails here')
  failNext = 'updatePlaylist'
  await click('Create')
  await page.getByText('Playlist created', { exact: true }).waitFor()
  await click('OK')
  assert.equal(count, 12)
  await goto('Blue hour')
  failNext = 'updatePlaylist'
  await click('Edit playlist')
  await form('Should fail', '')
  await click('Save changes')
  await qs('dialog [role=alert]').waitFor()
  await click('Cancel')
  console.log('Create, album, save queue, delete, partial success and permissions verified')
  await click('Settings')
  await click('Sign out')
  await btn('Connect').waitFor()
  auth = 'pass'
  await login()
  await click('Create playlist')
  await form('Password test', '')
  await click('Create')
  await closed()
  assert.equal(writes.at(-1)[2], 'pass')
  await click('Settings')
  await page.getByText('Keep playing in the tray on close').click()
  await btn('Sign out').click()
  await btn('Connect').waitFor()
  await btn('Close')
    .click({ timeout: 5000 })
    .catch(() => {})
  await sleep(1500)
  console.log('Both authentication methods passed. Native playlist smoke passed', writes.length)
}
run()
  .catch(async (e) => {
    console.log(e.stack, requests.join(','))
    if (page)
      try {
        console.log((await page.locator('body').innerText({ timeout: 2000 })).slice(-600))
        await page.screenshot({
          path: companion ? 'main-failure.png' : 'playlist-failure.png',
          timeout: 4000,
        })
      } catch {}
    process.exitCode = 1
  })
  .finally(async () => {
    if (browser) await browser.close().catch(() => {})
    if (child && child.exitCode === null) child.kill()
    api.closeAllConnections()
    api.close()
  })
