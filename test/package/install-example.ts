import { execFileSync, execSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const root = resolve(import.meta.dirname, '../..')

/** Installs the packed package next to a copy of the example, as a user would. Needs `bun run build` first. */
export function installExample(): string {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'ruzo-package-')))
  cpSync(join(root, 'examples/projects'), project, { recursive: true })
  mkdirSync(join(project, 'node_modules/@types'), { recursive: true })
  // Through a shell, because npm is a script on Windows.
  const packed = execSync(`npm pack --ignore-scripts --silent --pack-destination "${project}"`, { cwd: root, encoding: 'utf8' }).trim()
  execFileSync('tar', ['-xzf', packed], { cwd: project })
  renameSync(join(project, 'package'), join(project, 'node_modules/ruzo'))
  for (const name of ['typebox', '@types/node', 'undici-types', 'typescript']) {
    symlinkSync(join(root, 'node_modules', name), join(project, 'node_modules', name), 'junction')
  }
  writeFileSync(join(project, 'package.json'), '{ "type": "module" }')
  writeFileSync(join(project, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'NodeNext', strict: true, noEmit: true, allowImportingTsExtensions: true, resolveJsonModule: true, types: ['node'] },
  }))
  return project
}
