// Statistiche repo: righe di codice, file, commit, autori. Uso: node repo-stats.mjs [out.md] [badge.json]
// shortcut: righe di codice = righe non vuote (commenti inclusi), basta per un trend; upgrade a tokei/cloc se serve precisione.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { extname, basename } from 'node:path'

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim()
const root = git('rev-parse', '--show-toplevel')
process.chdir(root)

const CODE = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript (React)', '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.py': 'Python', '.cs': 'C#', '.rs': 'Rust', '.css': 'CSS', '.bat': 'Batch', '.ps1': 'PowerShell', '.rb': 'Ruby (SketchUp)',
}
const DOCS = new Set(['.md'])
const ASSETS = ['.glb', '.png', '.jpg', '.blend', '.xlsx', '.svg', '.pdf']
const SKIP = /(^|\/)(node_modules|dist-[^/]*|\.next[^/]*|public\/wasm|public\/workers|output)\//
const SKIP_FILE = /\.min\.js$|package-lock\.json$/

const files = git('ls-files').split('\n').filter(Boolean)
const lang = new Map()
const add = (k, loc, blank) => {
  const r = lang.get(k) ?? { files: 0, code: 0, blank: 0 }
  r.files++; r.code += loc; r.blank += blank; lang.set(k, r)
}
const big = []
let tests = 0, docLines = 0, docFiles = 0
const assets = Object.fromEntries(ASSETS.map(e => [e, 0]))

for (const f of files) {
  const ext = extname(f).toLowerCase()
  if (ext in assets) assets[ext] += 1 // asset ovunque, anche in cartelle escluse dal codice
  if (SKIP.test(f) || SKIP_FILE.test(f)) continue
  const isCode = ext in CODE, isDoc = DOCS.has(ext)
  if (!isCode && !isDoc) continue
  let txt
  try { txt = readFileSync(f, 'utf8') } catch { continue }
  const lines = txt.split(/\r?\n/)
  const blank = lines.filter(l => !l.trim()).length
  const loc = lines.length - blank
  if (isDoc) { docLines += loc; docFiles++; continue }
  add(CODE[ext], loc, blank)
  big.push([f, loc])
  if (/\.(test|spec)\.[tj]sx?$/.test(f) || /(^|\/)tests\//.test(f)) tests++
}

const rows = [...lang].sort((a, b) => b[1].code - a[1].code)
const tot = rows.reduce((s, [, r]) => ({ files: s.files + r.files, code: s.code + r.code, blank: s.blank + r.blank }), { files: 0, code: 0, blank: 0 })
const n = x => x.toLocaleString('it-IT')

const commits = git('rev-list', '--count', 'HEAD')
const since30 = git('rev-list', '--count', '--since=30 days ago', 'HEAD')
const first = git('log', '--reverse', '--format=%as', '--max-parents=0', 'HEAD').split('\n')[0]
const last = git('log', '-1', '--format=%as')
const authors = git('shortlog', '-sn', 'HEAD').split('\n').filter(Boolean).map(l => l.trim().replace(/^(\d+)\s+/, '$1 commit — '))

const md = `# Statistiche repository

_Generato automaticamente da \`STAIANO-3D/scripts/repo-stats.mjs\` — ultimo commit: ${last}_

## Riepilogo

| | |
|---|---|
| Righe di codice | **${n(tot.code)}** |
| File di codice | ${n(tot.files)} |
| File di test | ${n(tests)} |
| Righe di documentazione (.md) | ${n(docLines)} in ${n(docFiles)} file |
| Commit totali | ${n(Number(commits))} (ultimi 30 giorni: ${n(Number(since30))}) |
| Attivo dal | ${first} |

## Codice per linguaggio

| Linguaggio | File | Righe | % |
|---|--:|--:|--:|
${rows.map(([k, r]) => `| ${k} | ${n(r.files)} | ${n(r.code)} | ${(r.code / tot.code * 100).toFixed(1)}% |`).join('\n')}

## File più grandi

| File | Righe |
|---|--:|
${big.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([f, l]) => `| \`${f}\` | ${n(l)} |`).join('\n')}

## Asset tracciati

${ASSETS.map(e => `${e.slice(1).toUpperCase()}: ${n(assets[e])}`).join(' · ')}

## Autori

${authors.map(a => `- ${a}`).join('\n')}
`

writeFileSync(process.argv[2] ?? 'STATS.md', md)
if (process.argv[3]) {
  // formato endpoint shields.io
  const msg = tot.code >= 1000 ? `${(tot.code / 1000).toFixed(1)}k` : String(tot.code)
  writeFileSync(process.argv[3], JSON.stringify({ schemaVersion: 1, label: 'righe di codice', message: msg, color: 'e60012' }))
}
console.log(`ok: ${n(tot.code)} righe, ${tot.files} file di codice`)
