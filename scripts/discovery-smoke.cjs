// Run through playlist-smoke.cjs --discovery with the isolated QA build.
const assert = require('node:assert/strict')
const { setTimeout: sleep } = require('node:timers/promises')
const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const credits = { 'artist-credit': [{ name: 'Pale Coast' }] }
const group = { id: id(1), title: 'Offshore', ...credits }
const releases = [3, 2].map((n) => ({
  ...group,
  id: id(n),
  date: '202' + n + '-04-12',
  country: 'US',
  status: 'Official',
  disambiguation: n === 2 ? 'Standard' : 'Deluxe',
  media: [{ format: 'CD' }],
}))
const recordings = ['Low Tide', 'Moonlit Pier', 'Harbor Lights', 'Sea Glass'].map((title, i) => ({
  ...credits,
  title,
  id: id(10 + i),
  length: 206000 + i * 1000,
  'first-release-date': '2022-04-12',
  releases: [
    i === 3 ? { id: id(5), title: 'Outtakes' } : { ...releases[1], 'release-group': group },
  ],
}))
const calls = []
const artCalls = []
exports.artwork = (req, res, url, covers) => {
  assert.equal(url.search, '')
  assert.equal(req.headers.authorization, undefined)
  assert.equal(req.headers.cookie, undefined)
  const path = url.pathname
  if (path.startsWith('/image/')) {
    res.setHeader('Content-Type', 'image/png')
    return res.end(covers[Number(path.split('/').at(-1))])
  }
  artCalls.push(path)
  const [, type, mbid, size] = path.split('/')
  assert.ok(['release', 'release-group'].includes(type))
  assert.ok(['front-250', 'front-500'].includes(size))
  if (mbid === id(5) || mbid === id(6)) {
    res.statusCode = 404
    return res.end()
  }
  assert.ok([id(2), id(3), id(4)].includes(mbid))
  res.writeHead(307, { Location: '/image/' + (mbid === id(2) ? 4 : mbid === id(3) ? 6 : 2) })
  res.end()
}
const unavailable = new Set(['release-group', 'artist'])
let owned = 1,
  offline = false
exports.catalog = (req, res, url) => {
  assert.match(req.headers['user-agent'], /^Musika\/.*github.com/)
  for (const k of ['apiKey', 't', 's', 'u', 'c', 'v', 'f'])
    assert.equal(url.searchParams.has(k), false)
  assert.equal(url.searchParams.get('fmt'), 'json')
  const now = Date.now()
  if (calls.length) assert.ok(now - calls.at(-1) > 920, 'MusicBrainz calls must be spaced out')
  calls.push(now)
  function send(body) {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(body))
  }
  const entity = url.pathname.slice('/ws/2/'.length)
  if (url.searchParams.get('query')?.includes('outage*')) {
    if (entity === 'artist') return send({ artists: [], count: 0 })
    if (entity === 'release-group') return send({ 'release-groups': [], count: 0 })
    res.statusCode = 503
    return res.end()
  }
  if (unavailable.delete(entity)) {
    res.statusCode = 503
    return res.end()
  }
  if (entity === 'recording') return send({ recordings, count: 4 })
  if (entity === 'recording/' + id(14)) {
    assert.equal(url.searchParams.get('inc'), 'releases+release-groups')
    return send({ id: id(14), releases: [{ id: id(6), 'release-group': { id: id(4) } }] })
  }
  if (entity === 'release-group')
    return send({
      'release-groups': [group, { ...group, id: id(4), title: 'Coastal Skies' }],
      count: 2,
    })
  if (entity === 'artist') return send({ artists: [{ id: id(9), name: 'Pale Coast' }], count: 1 })
  if (entity === 'release') return send({ 'release-count': 2, releases })
  const edition = releases.find((r) => entity === 'release/' + r.id)
  assert.ok(edition)
  const list = recordings.slice(0, edition.id === id(2) ? 2 : 3)
  return send({
    ...edition,
    'release-group': group,
    media: [
      {
        position: 1,
        format: 'CD',
        'track-count': list.length,
        tracks: list.map((recording, i) => ({ recording, number: String(i + 1) })),
      },
    ],
  })
}
exports.library = ({ name, q, respond, fail, tracks }) => {
  if (offline) return fail(50)
  const album = {
    id: 'new',
    name: 'Offshore',
    artist: 'Pale Coast',
    songCount: owned,
    musicBrainzId: id(3),
  }
  const songs = recordings.slice(0, owned).map((r, i) => ({
    ...tracks[0],
    title: r.title,
    albumId: album.id,
    album: album.name,
    id: 't' + i,
    duration: r.length / 1000,
    musicBrainzId: i === 1 ? undefined : r.id,
  }))
  if (name === 'getAlbum') return respond({ album: { ...album, song: songs } })
  const query = q.get('query')
  if (query === 'Paged') {
    const start = Number(q.get('songOffset'))
    if (start === 0)
      return respond({
        searchResult3: {
          artist: [{ id: '1', name: 'Artist one' }],
          song: Array.from({ length: 150 }, (_, i) => ({ ...tracks[0], id: 'z' + i })),
        },
      })
    for (const kind of ['song', 'artist', 'album']) assert.equal(q.get(kind + 'Offset'), '150')
    return respond({ searchResult3: { artist: [{ id: '2', name: 'Artist two' }] } })
  }
  const song = songs.filter(
    (s) => query === s.musicBrainzId || query === s.title || query === 'Pale Coast',
  )
  return respond({
    searchResult3: {
      song,
      album: query === album.musicBrainzId || query === album.name ? [album] : [],
    },
  })
}
exports.run = async ({ page, btn, login, password, key }) => {
  const setting = page.getByLabel('Include MusicBrainz results')
  const wish = page.locator('.wish')
  const main = page.locator('main')
  const cover = (source, n) =>
    page.evaluate(
      async ({ source, id }) => {
        const { invoke } = window.__TAURI_INTERNALS__
        const { token } = await invoke('wishlist')
        return invoke('catalog_artwork', { token, source, id, size: 250 })
      },
      { source, id: id(n) },
    )
  const layout = async (name) => {
    await page.mouse.move(4, 4)
    for (const [width, height] of [
      [780, 540],
      [1320, 840],
    ]) {
      await page.setViewportSize({ width, height })
      await sleep(180)
      const overflow = await page
        .locator(
          '.library-head,.catalog-notice,.wish-tools,.catalog-row,.edition-tracks,.result-scroll',
        )
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.scrollWidth > node.clientWidth + 1)
            .map((node) => node.className),
        )
      assert.deepEqual(overflow, [])
      await page.screenshot({ path: name + (width === 780 ? '-small' : '') + '.png' })
    }
  }
  const logout = async () => {
    await btn('Settings').click()
    await btn('Sign out').click()
    await btn('Connect').waitFor()
  }
  const ready = async () => {
    await btn('Check library again').waitFor()
    await sleep(100)
  }
  await login()
  await page.keyboard.press('Control+k')
  const input = page.locator('.search input')
  assert.ok(await input.evaluate((e) => e === document.activeElement))
  await input.fill('Paged')
  await btn('Load next library page').click()
  await main.getByText('Artist two').waitFor()
  await input.fill('Pale Coast')
  await main.getByText('Low Tide').waitFor()
  await sleep(950)
  assert.equal(calls.length, 0)
  assert.equal(artCalls.length, 0)
  await btn('Settings').click()
  assert.ok(!(await setting.isChecked()))
  await setting.click()
  await page.getByRole('checkbox', { name: 'Include MusicBrainz results', checked: true }).waitFor()
  await btn('Close dialog').click()
  const outage = main.getByRole('status').filter({ hasText: 'MusicBrainz servers' })
  await outage.waitFor()
  await main.locator('.result-group h2 .spin').first().waitFor({ state: 'hidden', timeout: 16000 })
  assert.equal(unavailable.size, 0)
  assert.equal(await outage.count(), 1)
  assert.equal((await outage.innerText()).split('(503)').length - 1, 1)
  assert.equal(await main.getByText('No matches found').count(), 0)
  await main.getByText('Low Tide').waitFor()
  await btn('Add Moonlit Pier to wishlist').waitFor()
  const retry = btn('Retry MusicBrainz')
  await retry.focus()
  await layout('musicbrainz-unavailable')
  assert.ok(await retry.evaluate((button) => button === document.activeElement))
  await page.keyboard.press('Enter')
  await btn('Add Moonlit Pier to wishlist').waitFor({ timeout: 15000 })
  await main
    .getByRole('button', { name: 'Browse artist for Pale Coast' })
    .waitFor({ timeout: 15000 })
  await btn('Choose edition for Coastal Skies').waitFor()
  assert.equal(await outage.count(), 0)
  assert.equal(calls.length, 5, 'Only failed MusicBrainz sections should be retried')
  await sleep(250)
  assert.equal(await main.getByText('Low Tide', { exact: true }).count(), 1)
  const thumb = (label) => btn(label).locator('.art img')
  const imageSrc = async (image) => {
    await image.waitFor()
    await image.evaluate((el) => el.decode())
    return image.getAttribute('src')
  }
  const songArt = await imageSrc(thumb('Song details for Moonlit Pier'))
  assert.equal(await imageSrc(thumb('Song details for Harbor Lights')), songArt)
  const groupArt = await imageSrc(thumb('Choose edition for Coastal Skies'))
  assert.notEqual(groupArt, songArt)
  await btn('Song details for Sea Glass').locator('.art svg').waitFor()
  assert.equal(artCalls.filter((p) => p === '/release/' + id(2) + '/front-250').length, 1)
  assert.ok(artCalls.includes('/release/' + id(5) + '/front-250'))
  assert.ok(artCalls.includes('/release-group/' + id(4) + '/front-250'))
  assert.equal(
    await main.locator('.catalog-result [draggable=true],.catalog-result .heart').count(),
    0,
  )
  await layout('unified-search')
  await btn('Add Moonlit Pier to wishlist').focus()
  await page.keyboard.press('Enter')
  await btn('Remove Moonlit Pier from wishlist').waitFor()
  await btn('View editions').click()
  const edition = page.getByLabel('Album edition')
  await main.getByText('1 of 2 owned').waitFor()
  const large = main.locator('.release-summary .art img')
  assert.equal(await imageSrc(large), songArt)
  assert.equal(await edition.inputValue(), id(2))
  await edition.selectOption(id(3))
  await main.getByText('1 of 3 owned').waitFor()
  const editionArt = await imageSrc(large)
  assert.notEqual(editionArt, songArt)
  assert.ok(artCalls.includes('/release/' + id(3) + '/front-500'))
  await btn('Add Offshore to wishlist').click()
  await btn('Remove Offshore from wishlist').waitFor()
  await btn('Wishlist').click()
  await ready()
  assert.equal(await wish.count(), 2)
  const verifyWishes = async () => {
    assert.equal(await imageSrc(wish.nth(0).locator('.catalog-row img')), editionArt)
    assert.equal(await imageSrc(wish.nth(1).locator('.catalog-row img')), songArt)
  }
  await verifyWishes()
  // A song saved without a release ID resolves once, then reuses its cached group cover.
  assert.equal(await cover('recording', 14), groupArt)
  assert.ok(artCalls.includes('/release/' + id(6) + '/front-250'))
  assert.ok(
    !artCalls.includes('/release/' + id(3) + '/front-250'),
    'Reuse the cached edition cover',
  )
  const downloaded = artCalls.length
  await main.getByRole('button', { name: 'Songs', exact: true }).click()
  assert.equal(await wish.count(), 1)
  await main.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByLabel('Filter wishlist').fill('Harbor')
  assert.equal(await wish.count(), 1)
  await page.getByLabel('Filter wishlist').fill('')
  await wish.first().locator('.track-name').click()
  const expandedArt = wish.first().locator('.art img')
  assert.equal(await imageSrc(expandedArt), editionArt)
  assert.ok((await expandedArt.boundingBox()).width >= 76)
  await page.mouse.move(4, 4)
  await sleep(4700)
  await layout('wishlist')
  assert.equal(artCalls.length, downloaded)
  // An empty Navidrome search and a failed catalog request aren't a confirmed miss.
  await input.fill('Outage')
  await outage.waitFor()
  await main.locator('.result-group h2 .spin').first().waitFor({ state: 'hidden', timeout: 16000 })
  assert.equal(await main.getByText('No matches found').count(), 0)
  assert.equal(await main.locator('.result-group').count(), 0)
  assert.ok(await retry.isVisible())
  await logout()
  password()
  await login()
  await btn('Wishlist').click()
  await page.getByText('Your wishlist is empty').waitFor()
  assert.equal(await cover('release', 2), null, 'Covers are private to each profile')
  await btn('Settings').click()
  assert.ok(!(await setting.isChecked()))
  await btn('Close dialog').click()
  await logout()
  key()
  await login()
  await btn('Settings').click()
  await page.getByRole('checkbox', { name: 'Include MusicBrainz results', checked: true }).waitFor()
  assert.ok(await setting.isChecked())
  await setting.click()
  await page
    .getByRole('checkbox', { name: 'Include MusicBrainz results', checked: false })
    .waitFor()
  await btn('Close dialog').click()
  offline = true
  await btn('Wishlist').click()
  await main.getByText(/Some library checks failed/).waitFor()
  await ready()
  await verifyWishes()
  assert.equal(await cover('recording', 14), groupArt)
  assert.equal(await cover('release', 888), null)
  assert.equal(artCalls.length, downloaded, 'Disabled discovery can only read cached artwork')
  assert.equal(await wish.count(), 2)
  offline = false
  owned = 2
  await btn('Check library again').click()
  await main.getByText('2 of 3 owned').waitFor()
  await ready()
  assert.equal(await wish.count(), 1)
  owned = 3
  await btn('Check library again').click()
  await page.getByText('Your wishlist is empty').waitFor()
  assert.equal(calls.length, 12)
  await btn('Settings').click()
  await page.getByText('Keep playing in the tray on close').click()
  await btn('Sign out').click()
  await btn('Connect').waitFor()
  await btn('Close')
    .click()
    .catch(() => {})
  console.log(
    'Unified search, cover artwork, local caching, release selection, account isolation, offline recovery and automatic removal passed.',
  )
}
