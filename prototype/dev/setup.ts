// Usage: node setup.ts <directory>. Installs the packed package into a copy of the example.
import { execSync } from 'node:child_process'
import { cpSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
const root = resolve(import.meta.dirname, '../..'), app = resolve(process.argv[2]!)
cpSync(join(root, 'examples/projects'), app, { recursive: true })
execSync(`npm pack --ignore-scripts --pack-destination "${app}"`, { cwd: root, stdio: 'inherit' })
writeFileSync(join(app, 'package.json'), '{ "type": "module" }')
writeFileSync(join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'NodeNext', strict: true, noEmit: true, allowImportingTsExtensions: true, resolveJsonModule: true, types: ['node'] } }))
execSync(`npm install --no-audit --no-fund ./${readdirSync(app).find((f) => f.endsWith('.tgz'))} typebox@1.4.13 typescript@7.0.2 @types/node@26.6.6`, { cwd: app, stdio: 'inherit' })
