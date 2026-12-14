import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const { version } = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const tauri = JSON.parse(read('src-tauri/tauri.conf.json'))
const cargo = read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)
const locked = read('src-tauri/Cargo.lock').match(/name = "musika"\s+version = "([^"]+)"/)
for (const v of [tauri.version, cargo?.[1], locked?.[1], lock.version, lock.packages[''].version]) {
  assert.equal(v, version, 'Desktop package and lockfile versions must agree')
}
assert.equal(tauri.identifier, 'app.musika.desktop', 'Check storage and credential compatibility')
if (process.env.GITHUB_REF_TYPE === 'tag') assert.equal(process.env.GITHUB_REF_NAME, 'v' + version)
console.log('Musika ' + version + ' release metadata checked')
