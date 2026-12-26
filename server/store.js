import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
export const DATA = process.env.DATA_DIR ?? fileURLToPath(new URL('../data/', import.meta.url));
const p = n => `${DATA.replace(/\/$/, '')}/${n}.json`;
export async function load(name, fallback) {
  try { return JSON.parse(await readFile(p(name), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
export async function save(name, value) {
  await mkdir(DATA, { recursive: true });
  await writeFile(p(name) + '.tmp', JSON.stringify(value));
  await rename(p(name) + '.tmp', p(name));
}
