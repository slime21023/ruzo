// Usage: node scenarios.ts <runtime> <app directory>. Drives ruzo dev as a person with an editor would.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
const [runtime = 'node', root = '.'] = process.argv.slice(2)
const port = 4200 + (runtime === 'bun' ? 1 : 0), base = `http://localhost:${port}`
const dev = spawn(runtime, [join(import.meta.dirname, 'dev.ts'), '--port', String(port)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''; dev.stdout.on('data', (c) => { log += c }); dev.stderr.on('data', (c) => { log += c })
const path = (f: string) => join(root, f), read = (f: string) => readFileSync(path(f), 'utf8')
const inPlace = (f: string, t: string) => writeFileSync(path(f), t)
const replace = (f: string, t: string) => { writeFileSync(path(f) + '~tmp', t); renameSync(path(f) + '~tmp', path(f)) }
const html = async (p = '/projects') => { // resolves with the page as far as it was sent, and a promise for its end
  const answer = await new Promise<import('node:http').IncomingMessage>((ok, no) => get(base + p, { headers: { accept: 'text/html' } }, ok).on('error', no))
  let body = ''; answer.on('data', (c) => { body += c }); await sleep(100)
  return { status: answer.statusCode, text: () => body, end: once(answer, 'end') }
}
let failures = 0
const check = (name: string, ok: unknown, extra: unknown = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`) }
const times: number[] = []
const c = 'controllers/projects.ts', original = read(c), s = 'services.ts', services = read(s)
try {
  while (!log.includes('ready in')) await sleep(50)
  check('serves the app', (await fetch(`${base}/projects`)).status === 200)
  for (const [how, save] of [['in place', inPlace], ['by replacing', replace]] as const) {
    let seen = 0
    for (let i = 0; i < 4; i++) {
      save(c, original.replace('Ok([...services.projects.list(params.page ?? 1)])', `Ok([...services.projects.list(1)].map((p) => ({ ...p, name: '${how} ${i}' })))`))
      await sleep(5)
      const began = performance.now()
      const rows = await (await fetch(`${base}/projects`)).json()
      times.push(performance.now() - began)
      if (rows[0]?.name === `${how} ${i}`) seen++
    }
    check(`4 saves ${how}, requested 5 ms later`, seen === 4, `${seen}/4`)
  }
  replace(c, original.replace('export const show', 'export const shwo')); await sleep(5)
  let page = await html()
  check('missing action: names it', page.status === 500 && page.text().includes('projects.show has no action'))
  console.log(page.text().replace(/<style>.*<\/style>/, '').replace(/<[^>]+>/g, '\n').slice(0, 1800))
  replace(c, original); await Promise.race([page.end, sleep(15000)])
  check('page reloads itself when fixed', page.text().includes('location.reload()'))
  replace(c, original.replace('params<{ id: number }>', 'params<{ id: string }>')); await sleep(5)
  page = await html(); check('type error only: file and line', /projects\.ts|app\.ts/.test(page.text()) && page.status === 500)
  const json = await (await fetch(`${base}/projects`)).json(); check('other clients get problem+json', json.errors?.length > 0, JSON.stringify(json).slice(0, 700))
  replace(c, original.replace('export const list = Public', 'export const list = = Public')); await sleep(5)
  page = await html(); check('syntax error', page.status === 500, page.text().replace(/<style>.*<\/style>/, '').replace(/<[^>]+>/g, '\n').slice(0, 700))
  replace(c, original); replace(s, services.replace('const rows', `if (Date.now()) throw new Error('no database')\n  const rows`)); await sleep(5)
  page = await html(); check('services fail', page.text().includes('no database'))
  replace(s, services.replace('const rows', `setTimeout(() => { throw new Error('late crash') }, 300)\n  const rows`)); await sleep(5)
  await fetch(`${base}/projects`).catch(() => {}); await sleep(900)
  page = await html(); check('crash after start', page.text().includes('late crash'), page.status)
  replace(s, services); await sleep(5); check('recovers', (await fetch(`${base}/projects`)).status === 200)
  // A slow action is cut off by a reload: a GET must still be answered, by the new code.
  replace(c, original.replace('.handle(({ params, services }) => Ok([', '.handle(async ({ params, services }) => (await new Promise((done) => setTimeout(done, 3000)), Ok([').replace('?? 1)]))', '?? 1)])))')); await sleep(5)
  await html('/missing'); const slow = fetch(`${base}/projects`); await sleep(200); replace(c, original)
  const slowBegan = Date.now(); const cut = await slow; check('a GET cut off by a reload is answered', cut.status === 200 && Date.now() - slowBegan < 2500, cut.status)
  const runs = () => log.split('↻').length, had = runs()
  replace(c, original); mkdirSync(path('node_modules/x'), { recursive: true }); inPlace('node_modules/x/a.js', '1'); await sleep(500)
  check('same text and node_modules: no restart', runs() === had)
  mkdirSync(path('lib/deep'), { recursive: true }); inPlace('lib/deep/a.ts', 'export const a = 1\n'); await sleep(400)
  const afterNew = runs(); replace('lib/deep/a.ts', 'export const a = 2\n'); await sleep(400)
  check('new directory is watched', afterNew > had && runs() > afterNew)
  await fetch(`${base}/projects`)
  let removed = true; try { rmSync(path('lib'), { recursive: true }) } catch { removed = false }
  check('a watched directory can be deleted', removed); await sleep(400)
  const last = await fetch(`${base}/projects`); check('still serves', last.status === 200, `${last.status} ${(await last.text()).slice(0, 200)}`)
  replace(c, original.replace('export const show', 'export const shwo')); await sleep(5)
  const evil = await new Promise<number>((ok) => get(base, { headers: { host: 'evil.example', accept: 'text/html' } }, (a) => { let n = 0; a.on('data', (d) => { n += d.length }); a.on('end', () => ok(n)) }))
  check('foreign host sees no source', evil === 0)
  replace(c, original); await sleep(5); await fetch(`${base}/projects`)
  console.log('reload ms:', times.map(Math.round).join(' '))
} catch (error) { failures++; console.log('FAIL', error, log) }
finally { inPlace(c, original); inPlace(s, services) }
dev.kill('SIGKILL'); await sleep(700)
console.log(log.slice(-1500)); console.log(`${failures} failures`); process.exit(failures ? 1 : 0)
