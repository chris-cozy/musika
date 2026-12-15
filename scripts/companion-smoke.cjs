// Run with node scripts/playlist-smoke.cjs --companion using its guarded QA launcher.
const assert = require('node:assert/strict')
const { setTimeout: sleep } = require('node:timers/promises')

// 30 seconds of silent mono PCM. Seek near the end to exercise natural advancement.
const wav = Buffer.alloc(44 + 96000 * 30)
wav.write('RIFF')
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(48000, 24)
wav.writeUInt32LE(96000, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(wav.length - 44, 40)
const longTitle = 'Northbound on the last train through the mountains at dusk'
function gate() {
  const request = Promise.withResolvers()
  const reply = Promise.withResolvers()
  return {
    hold() {
      request.resolve()
      return reply.promise
    },
    async release() {
      const timer = setTimeout(() => request.reject(new Error('Expected mock request')), 5000)
      try {
        await request.promise
      } finally {
        clearTimeout(timer)
        reply.resolve()
      }
    },
  }
}
const delayedCover = gate(),
  delayedStream = gate()
let restored = false
exports.respond = async ({ req, res, name, q, respond, covers, album, tracks }) => {
  const id = q.get('id')
  if (name === 'getAlbumList2') return respond({ albumList2: { album: [album] } })
  if (name === 'getAlbum') {
    const song = tracks
      .slice(0, 4)
      .map((t) => ({ ...t, album: album.name, albumId: album.id, duration: 30, suffix: 'wav' }))
    Object.assign(song[2], { title: longTitle, artist: '', coverArt: '' })
    return respond({ album: { ...album, song } })
  }
  if (name === 'getCoverArt') {
    // Hold the second cover until Mika has already advanced to a different song.
    if (id === '1' && q.get('size') === '96') await delayedCover.hold()
    res.setHeader('Content-Type', 'image/png')
    return res.end(covers[restored ? 8 : +id])
  }
  if (name === 'stream') {
    if (id === 't2') await delayedStream.hold()
    const n = Number((req.headers.range || '').match(/\d+/)?.[0] || 0)
    res.setHeader('Content-Type', 'audio/wav')
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Content-Length', wav.length - n)
    if (req.headers.range) {
      res.statusCode = 206
      res.setHeader('Content-Range', 'bytes ' + n + '-' + (wav.length - 1) + '/' + wav.length)
    }
    res.end(wav.subarray(n))
    return
  }
  return respond()
}

exports.run = async ({ page, browser, btn, login, tracks }) => {
  const visible = (label) =>
    page.evaluate(
      (label) => window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label }),
      label,
    )
  async function toggleCompanion() {
    await btn('Settings').click()
    await page.getByText('Desktop companion', { exact: true }).click()
    await page.getByRole('combobox', { name: 'Sleep after' }).selectOption('1')
    await btn('Close dialog').click()
  }
  await toggleCompanion()
  let mika
  for (let i = 0; i < 80 && !mika; i++) {
    mika = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p !== page && p.url().includes('tauri.localhost'))
    if (!mika) await sleep(100)
  }
  assert.ok(mika, 'No native companion')
  mika.setDefaultTimeout(9000)
  const action = (name) => mika.getByRole('button', { name, exact: true })
  const title = (i) =>
    mika
      .locator('.mika-copy strong')
      .getByText(i === 2 ? longTitle : tracks[i].title, { exact: true })
      .waitFor()
  const mode = (name, timeout = 9000) =>
    mika.locator('.mascot[data-mode=' + name + ']').waitFor({ timeout })
  const reaction = async (kind) => {
    for (const view of [mika, page])
      await view.locator('.mascot[data-reaction=' + kind + ']').waitFor({ timeout: 3500 })
  }
  const state = () => mika.evaluate(() => window.__TAURI_INTERNALS__.invoke('mika_state'))
  const cover = mika.locator('.art img')
  const leave = async () => {
    await mika.mouse.move(-5, -5)
    await sleep(280)
  }
  const hover = async () => {
    await mika.mouse.move(125, 210)
    await sleep(260)
  }
  const shot = (name) => mika.screenshot({ path: name + '.png', omitBackground: true })
  const mainTitle = () => page.locator('footer .song-label strong').textContent()
  const signOut = async () => {
    await btn('Settings').click()
    await btn('Sign out').click()
    await mika.locator('.mika-bar').waitFor()
  }
  try {
    await mika.locator('.mika-bar').waitFor()
    const dimensions = await mika.evaluate(() => [innerWidth, innerHeight])
    assert.deepEqual(dimensions, [248, 296])
    await btn('Settings').click()
    for (const [outfit, color] of [
      ['knit', 'pink'],
      ['hoodie', 'accent'],
    ]) {
      await page.getByRole('combobox', { name: 'Outfit' }).selectOption(outfit)
      await page.getByRole('combobox', { name: 'Headphone color' }).selectOption(color)
      for (const view of [page, mika]) {
        await view
          .locator('.mascot[data-outfit=' + outfit + '][data-headphones=' + color + ']')
          .waitFor()
      }
    }
    await btn('Close dialog').click()
    console.log('Outfit and headphone color reached both portraits')
    for (const side of [-1, 1]) {
      await mika.mouse.move(124 + side * 95, 104)
      await mika.waitForFunction(
        (side) =>
          side *
            parseFloat(
              document.querySelector('[data-part=pupils]').getAttribute('transform').slice(10),
            ) >
          3,
        side,
        { timeout: 4000 },
      )
    }
    await mika.locator('.mascot').click()
    await mode('clicked')
    await reaction('click')
    await mika.locator('.mascot').click()
    await mika.locator('.mascot').click()
    await mika.waitForFunction(
      async () => (await window.__TAURI_INTERNALS__.invoke('mika_state')).reaction?.level >= 3,
    )
    // Move the pointer in the portrait's own coordinates, including during a tilt.
    for (const x of [105, 205, 105, 205]) {
      const point = await mika.locator('[data-part=head]').evaluate((el, px) => {
        const p = new DOMPoint(px, 60).matrixTransform(el.getScreenCTM())
        return [p.x, p.y]
      }, x)
      await mika.mouse.move(...point, { steps: 4 })
      await sleep(95)
    }
    await reaction('pat')
    assert.ok((await state()).mood.annoyance < 0.2)
    await sleep(310)
    await shot('companion-pat')
    console.log('Shared clicks, head pats and reconciliation passed')
    await login()
    await page.getByTitle('Afterglow · Pale Coast').click()
    await btn('Play all').click()
    await mode('listening')
    await title(0)
    await cover.waitFor()
    const first = await cover.getAttribute('src')
    await sleep(1350)
    // Report cadence without imposing a hardware-dependent pass threshold.
    const cadence = await Promise.all(
      [page, mika].map((view) =>
        view.evaluate(async () => {
          const portrait = document.querySelector('.mascot')
          let frames = 0
          const counter = new MutationObserver(() => {
            frames++
          })
          counter.observe(portrait, { attributes: true, attributeFilter: ['data-mode'] })
          const start = performance.now()
          await new Promise((resolve) => setTimeout(resolve, 2500))
          counter.disconnect()
          return Math.round((frames * 1000) / (performance.now() - start))
        }),
      ),
    )
    console.log('Listening updates per second for sidebar and companion', cadence)
    await leave()
    const bounds = await mika.locator('.mascot').boundingBox()
    assert.equal((await mika.locator('.mika-controls').boundingBox()).height, 0)
    await shot('companion')
    await hover()
    assert.deepEqual(await mika.locator('.mascot').boundingBox(), bounds)
    await shot('companion-hover')
    await page.locator('footer .heart').click()
    await reaction('favorite')
    assert.ok((await state()).mood.contentment > 0)
    await sleep(600)
    await shot('companion-favorite')
    console.log('Shared favorite reaction passed')
    await btn('Close').click()
    await sleep(450)
    assert.equal(await visible('main'), false)
    await action('Pause').click()
    await title(0)
    await mode('idle')
    const paused = await state()
    assert.ok(paused.headset.removeAt - paused.now > 6000)
    await mika.locator('.mascot[data-headset=neck]').waitFor({ timeout: 12000 })
    await leave()
    await shot('companion-collar')
    await hover()
    await action('Play').click()
    await mode('listening')
    await mika.locator('.mascot[data-headset=worn]').waitFor()
    console.log('Headphones rested on the collar and returned to the ears with main hidden')
    // Re-enter after waiting for the lift. WebView2 can drop hover while
    // the real cursor is outside the native window.
    await hover()
    await action('Next').click()
    await title(1)
    await action('Next').click()
    await title(2)
    await mika.locator('.mika-buffer').waitFor()
    await mika.locator('.art svg').waitFor()
    assert.equal(await mika.locator('.mika-copy span').textContent(), 'Unknown artist')
    assert.ok(
      await mika
        .locator('.mika-copy strong')
        .evaluate(
          (el) =>
            el.title === el.innerText &&
            el.scrollWidth > el.clientWidth &&
            getComputedStyle(el).textOverflow === 'ellipsis',
        ),
    )
    await delayedStream.release()
    await mode('listening')
    await action('Next').click()
    await title(3)
    await cover.waitFor()
    const latest = await cover.getAttribute('src')
    await delayedCover.release()
    await sleep(320)
    assert.notEqual(latest, first)
    assert.equal(await cover.getAttribute('src'), latest)
    await action('Previous').click()
    await title(2)
    assert.equal(await visible('main'), false)
    await action('Open Musika').click()
    await sleep(500)
    assert.ok(await visible('main'))
    assert.equal(await mainTitle(), longTitle)
    console.log('Tray transport, buffering, late covers, metadata and restore passed')

    await leave()
    await mika.emulateMedia({ reducedMotion: 'reduce' })
    await mika.keyboard.press('Tab')
    await mika.waitForFunction(() => document.querySelector('.mika-controls').offsetHeight > 0)
    assert.equal(
      await mika
        .locator('.mika-controls')
        .evaluate((el) => getComputedStyle(el).transitionDuration),
      '0s',
    )
    for (
      let i = 0;
      i < 8 && !(await action('Pause').evaluate((el) => el.matches(':focus-visible')));
      i++
    )
      await mika.keyboard.press('Tab')
    assert.ok(
      await action('Pause').evaluate(
        (el) => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none',
      ),
    )
    await mika.keyboard.press('Space')
    await action('Play').waitFor()
    await mika.keyboard.press('Enter')
    await action('Pause').waitFor()
    await mika.emulateMedia({ reducedMotion: 'no-preference' })
    const seekEnd = () =>
      page.evaluate(() =>
        window.__TAURI_INTERNALS__.invoke('control', { action: { type: 'seek', value: 29 } }),
      )
    await btn('Repeat · off').click()
    await btn('Repeat · all').click()
    await btn('Repeat · one').waitFor()
    await seekEnd()
    await page.waitForFunction(
      () => Number(document.querySelector('input[aria-label=Seek]').value) >= 28,
    )
    await page.waitForFunction(
      () => Number(document.querySelector('input[aria-label=Seek]').value) < 3,
    )
    await title(2)
    await btn('Repeat · one').click()
    await seekEnd()
    await title(3)
    await btn('Play all').click()
    await title(0)
    await btn('Shuffle').click()
    await hover()
    await action('Next').click()
    await mika.waitForFunction(
      () => document.querySelector('.mika-copy strong').textContent !== 'Low Tide',
    )
    await page.waitForFunction(
      () => document.querySelector('footer .song-label strong').textContent !== 'Low Tide',
    )
    assert.equal(await mainTitle(), await mika.locator('.mika-copy strong').textContent())
    await btn('Shuffle').click()
    console.log('Keyboard, reduced motion, repeat, automatic advance and shuffle passed')

    await btn('Play all').click()
    await title(0)
    await cover.waitFor()
    await action('Pause').click()
    await action('Play').waitFor()
    await signOut()
    restored = true
    await login()
    await title(0)
    await hover()
    await action('Play').waitFor()
    await cover.waitFor()
    assert.notEqual(await cover.getAttribute('src'), first)
    await action('Hide Mika').click()
    await page.waitForFunction(() => JSON.parse(localStorage['musika.style']).companion === false)
    assert.equal(await visible('mika'), false)
    await toggleCompanion()
    await title(0)
    await leave()
    await mika.locator('.mascot[data-outfit=hoodie][data-headset=away]').waitFor()
    console.log('Reconnection, cover invalidation and paused queue passed. Waiting for sleep.')
    await mode('sleeping', 68000)
    await title(0)
    await hover()
    await action('Play').click()
    await mode('waking')
    assert.equal((await state()).shortNap, true)
    await mode('listening')
    await mika.keyboard.press('Escape')
    await page.waitForFunction(() => JSON.parse(localStorage['musika.style']).companion === false)
    await btn('Settings').click()
    await page.getByText('Keep playing in the tray on close').click()
    await btn('Sign out').click()
    await btn('Connect').waitFor()
    await btn('Close')
      .click({ timeout: 5000 })
      .catch(() => {})
    await sleep(1200)
    console.log('Companion sleep, wake and close passed')
  } catch (error) {
    console.log(
      await mika
        .locator('body')
        .innerText({ timeout: 2500 })
        .catch(() => ''),
      await mika
        .locator('.mascot')
        .getAttribute('data-mode', { timeout: 1000 })
        .catch(() => ''),
    )
    await shot('companion-failure').catch(() => {})
    throw error
  }
}
