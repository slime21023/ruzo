// node large.ts <app dir> <runtime> <controllers>: adds controllers, then measures ruzo dev
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
const [dir, rt, count] = process.argv.slice(2) as [string, string, string]; const n = Number(count)
const src = readFileSync(join(dir, 'controllers/projects.ts'), 'utf8')
mkdirSync(join(dir, 'gen'), { recursive: true })
let routes = "import { DELETE, GET, POST, int } from 'ruzo'\nexport const routes = {\n", ctrls = ''
for (let i = 0; i < n; i++) {
  mkdirSync(join(dir, `gen/m${i}`), { recursive: true })
  let imports = ''
  for (let j = 0; j < 9; j++) { writeFileSync(join(dir, `gen/m${i}/h${j}.ts`), `export interface T${j} { a: number; b: string[] }\nexport const f${j} = (x: T${j}): string => x.b.join(String(x.a))\n`.repeat(1)); imports += `import './h${j}.ts'\n` }
  writeFileSync(join(dir, `gen/m${i}/c.ts`), imports + src.replaceAll("'../", "'../../"))
  routes += `  c${i}: { list: GET('/c${i}', { query: { page: int } }), show: GET('/c${i}/:id', { params: { id: int } }), create: POST('/c${i}'), remove: DELETE('/c${i}/:id', { params: { id: int } }) },\n`
  ctrls += `    c${i}: () => import('./gen/m${i}/c.ts'),\n`
}
writeFileSync(join(dir, 'routes.ts'), routes + '}\n')
writeFileSync(join(dir, 'app.ts'), `import { createApp } from 'ruzo'\nimport { routes } from './routes.ts'\nimport { createServices } from './services.ts'\nexport default createApp({ routes, controllers: {\n${ctrls}}, services: () => createServices([]) })\n`)
const dev = spawn(rt, ['node_modules/ruzo/dist/cli/main.js', 'dev', '--port', '0'], { cwd: dir }); let log = ''
dev.stdout.on('data', c => log += c); dev.stderr.on('data', c => log += c)
while (!/Ready|✗/.test(log)) await new Promise(r => setTimeout(r, 50))
const url = /http:\S+/.exec(log)![0]
if (log.includes('✗')) console.log(log.slice(0, 1500))
const time = async () => { const t = performance.now(); const r = await fetch(url + '/c0'); await r.text(); return [r.status, performance.now() - t] as const }
const reload = [], plain = []
for (let i = 0; i < 4; i++) { appendFileSync(join(dir, 'gen/m1/c.ts'), `// ${i}\n`); reload.push(Math.round((await time())[1])) ; for (let k = 0; k < 5; k++) plain.push((await time())[1].toFixed(1)) }
console.log(rt, n, 'controllers', n * 10, 'files;', 'first', /Ready in \d+ ms/.exec(log)?.[0], '; reload', reload.join(' '), '; request', plain.join(' '))
dev.kill(); process.exit()
