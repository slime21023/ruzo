import { execSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const root = resolve(import.meta.dirname, '../..')

const { devDependencies }: { readonly devDependencies: Readonly<Record<string, string>> } =
  JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const versions: Readonly<Record<string, string | undefined>> = { ...devDependencies, typescript: process.env.RUZO_TEST_TYPESCRIPT || devDependencies.typescript }

/**
 * Installs the packed package into a copy of the example, as a user would. Needs `bun run build` first.
 * RUZO_TEST_DIR and RUZO_TEST_TYPESCRIPT choose another place, such as a network drive, and another compiler.
 */
export function installExample(): string {
  const project = mkdtempSync(join(process.env.RUZO_TEST_DIR || realpathSync(tmpdir()), 'ruzo-package-'))
  cpSync(join(root, 'examples/projects'), project, { recursive: true })
  writeFileSync(join(project, 'package.json'), '{ "type": "module" }')
  writeFileSync(join(project, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'NodeNext', strict: true, noEmit: true, allowImportingTsExtensions: true, resolveJsonModule: true, types: ['node'] },
  }))
  // Through a shell, because npm is a script on Windows.
  const packed = execSync(`npm pack --ignore-scripts --silent --pack-destination "${project}"`, { cwd: root, encoding: 'utf8' }).trim()
  const packages = ['typebox', 'typescript', '@types/node']
  const wanted = packages.map((name) => `${name}@${versions[name]}`).join(' ')
  execSync(`npm install --silent --no-audit --no-fund --prefer-offline "./${packed}" ${wanted}`, { cwd: project })
  return project
}
