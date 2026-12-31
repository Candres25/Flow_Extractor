// SPDX-License-Identifier: GPL-3.0-only
// Compilación y empaquetado sin instalar Electron en el proyecto.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.FLOW_RELEASE_DIR ?? path.join(root, 'release');
const product = JSON.parse(readFileSync(path.join(root, 'electron/package.json'), 'utf8')).productName;
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} terminó con código ${result.status}`);
}
if (!process.argv.includes('--skip-build')) run('bun', ['run', 'build']);
// La compilación queda en dist/{client,server} en Lovable y en .output/{public,server} fuera de él.
const builds = [
  { client: 'dist/client', server: 'dist/server' },
  { client: '.output/public', server: '.output/server' },
].filter((b) => existsSync(path.join(root, b.server)));
const built = (b) => statSync(path.join(root, b.server)).mtimeMs;
const build = builds.sort((a, b) => built(b) - built(a))[0];
if (!build) throw new Error('Falta la compilación (dist o .output).');
const stage = mkdtempSync(path.join(tmpdir(), 'flow-extractor-'));
try {
  for (const file of ['main.cjs', 'package.json', 'icon.ico']) cpSync(path.join(root, 'electron', file), path.join(stage, file));
  for (const part of ['client', 'server']) cpSync(path.join(root, build[part]), path.join(stage, 'dist', part), { recursive: true });
  cpSync(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE.Flow-Extractor.txt'));
  cpSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(stage, 'THIRD_PARTY_NOTICES.md'));
  writeFileSync(path.join(stage, 'LEEME.txt'), `${product}\nCAQJ\nGeneral Public License v3.0.\n\nDescomprime toda la carpeta y abre ${product}.exe.\nMonta el archivo .wtg.sqlite. No necesita Python ni Internet.\nEl paquete no está firmado. Verifica su procedencia.\n\nConsulta LICENSE.Flow-Extractor.txt y los avisos de terceros.\nEl distribuidor debe proporcionar el código fuente de esta versión\njunto al binario o en la misma Release de GitHub.\n`);
  const notices = path.join(stage, 'THIRD_PARTY_LICENSES');
  mkdirSync(notices);
  const visited = new Set();
  function collect(directory) {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const dir = path.join(directory, entry.name);
      if (entry.name.startsWith('@')) { collect(dir); continue; }
      const manifest = path.join(dir, 'package.json');
      if (!existsSync(manifest)) continue;
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
      const identity = `${pkg.name}@${pkg.version}`;
      if (visited.has(identity)) continue;
      visited.add(identity);
      const dest = path.join(notices, identity.replace(/[^a-zA-Z0-9._-]/g, '_'));
      mkdirSync(dest, { recursive: true });
      writeFileSync(path.join(dest, 'package-notice.json'), JSON.stringify({ name: pkg.name, version: pkg.version, license: pkg.license, author: pkg.author, repository: pkg.repository }, null, 2));
      for (const file of readdirSync(dir, { withFileTypes: true })) {
        if (file.isFile() && /^(licen[cs]e|copying|notice|copyright|ofl)([._-]|$)/i.test(file.name)) cpSync(path.join(dir, file.name), path.join(dest, file.name));
      }
      collect(path.join(dir, 'node_modules'));
    }
  }
  collect(path.join(root, 'node_modules'));
  run('bunx', ['--yes', '@electron/packager@18.3.6', stage, product, '--platform=win32', '--arch=x64', '--electron-version=45.8.2', `--out=${output}`, `--icon=${path.join(root, 'electron/icon.ico')}`, '--overwrite']);
  console.log(`Portátil listo: ${path.join(output, `${product}-win32-x64`)}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
