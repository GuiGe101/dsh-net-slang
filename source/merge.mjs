/**
 * 把 _slang-raw/*.json 合并成 lib/terms/harvest.mjs。
 *
 * 规则：
 *   - 已经在现有四个词库文件里的词跳过（不覆盖我手写过的释义）
 *   - 缺 term / meaning / source 的条目丢掉（没出处的东西不进词库）
 *   - 同一个词在多份 raw 里出现时合并：aliases 取并集，meaning 取更长的那条
 *   - when / source 保留，工具返回时会给出来
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = join(here, '..')
const rawDir = join(here, 'raw')
const outFile = join(pkg, 'lib', 'terms', 'harvest.mjs')

const { normalize } = await import('file:///' + join(pkg, 'lib', 'dictionary.mjs').replace(/\\/g, '/'))

// ---- 现有词库的已知词 ----
const existing = new Set()
for (const file of ['abbr', 'phonetic', 'meme', 'scene']) {
  const mod = await import('file:///' + join(pkg, 'lib', 'terms', file + '.mjs').replace(/\\/g, '/'))
  for (const row of mod.default) {
    const [term, , options = {}] = row
    for (const form of [term, ...(options.aliases ?? [])]) {
      const key = normalize(form)
      if (key) existing.add(key)
    }
  }
}

// ---- 读 raw ----
if (!existsSync(rawDir)) {
  console.log('没有 _slang-raw 目录，什么都做不了。')
  process.exit(1)
}

function parseJsonFile(path) {
  let text = readFileSync(path, 'utf8')
  text = text.replace(/^\uFEFF/, '').trim()
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(text)
  if (fence) text = fence[1]
  try {
    const data = JSON.parse(text)
    return Array.isArray(data) ? data : Array.isArray(data?.terms) ? data.terms : []
  } catch (error) {
    console.log('  解析失败 ' + path + ': ' + error.message)
    return []
  }
}

const rawFiles = readdirSync(rawDir).filter((n) => n.endsWith('.json'))
console.log('原始文件 ' + rawFiles.length + ' 份')

let received = 0
const dropped = []
const byKey = new Map()
const looseMap = new Map()

/** 把各种占位符写法抹平，用来判断两条是不是同一个词。 */
function looseKey(term) {
  return String(term)
    .replace(/[×xX]+/g, 'X')
    .replace(/[\s·,，.。!！?？、"'“”‘’]/g, '')
    .toLowerCase()
}

for (const file of rawFiles) {
  const rows = parseJsonFile(join(rawDir, file))
  received += rows.length
  for (const row of rows) {
    const term = String(row?.term ?? '').trim()
    const meaning = String(row?.meaning ?? '').trim()
    const source = String(row?.source ?? '').trim()
    if (!term || !meaning) { dropped.push({ file, term: term || '(无词)', why: '缺 term 或 meaning' }); continue }
    if (!source) { dropped.push({ file, term, why: '缺 source' }); continue }
    if (meaning.length < 6) { dropped.push({ file, term, why: '释义太短：' + meaning }); continue }
    if (/^(网络流行语|网络用语|一个梗|某个梗)$/.test(meaning)) { dropped.push({ file, term, why: '释义是空话' }); continue }

    const key = normalize(term)
    if (!key) continue
    if (existing.has(key)) { dropped.push({ file, term, why: '已有同名词条' }); continue }

    const entry = {
      term,
      aliases: Array.isArray(row.aliases) ? row.aliases.map(String).map((s) => s.trim()).filter(Boolean) : [],
      meaning,
      // 接梗用：他说上半句，这里是要接的下半句。
      answer: String(row.answer ?? '').trim() || undefined,
      usage: String(row.usage ?? '').trim() || undefined,
      example: String(row.example ?? '').trim() || undefined,
      warn: String(row.warn ?? '').trim() || undefined,
      when: String(row.when ?? '').trim() || undefined,
      source,
      file,
    }

    // 占位符写法不同也算同一个词：「公主请××」和「公主请XX」、
    // 「古希腊掌管××的神」和「古希腊掌管XX的神」。不合并就会在词库里
    // 出现两条几乎一样的条目，查一个还能带出另一个。
    const loose = looseKey(term)
    const prev = byKey.get(key) ?? looseMap.get(loose)
    if (!prev) {
      byKey.set(key, entry)
      looseMap.set(loose, entry)
      continue
    }
    // 合并重复词
    if (entry.meaning.length > prev.meaning.length) prev.meaning = entry.meaning
    if (!prev.answer && entry.answer) prev.answer = entry.answer
    if (!prev.usage && entry.usage) prev.usage = entry.usage
    if (!prev.example && entry.example) prev.example = entry.example
    if (!prev.warn && entry.warn) prev.warn = entry.warn
    if (!prev.when && entry.when) prev.when = entry.when
    // 另一种写法本身也当成别名留下来，否则它就查不到了
    const extra = entry.term === prev.term ? entry.aliases : [...entry.aliases, entry.term]
    prev.aliases = [...new Set([...prev.aliases, ...extra])].filter((a) => normalize(a) !== normalize(prev.term))
  }
}

const kept = [...byKey.values()]
console.log('收到 ' + received + ' 条，去重后可用 ' + kept.length + ' 条，丢弃 ' + dropped.length + ' 条')

// ---- 生成 harvest.mjs ----
const q = (value) => JSON.stringify(value)

const lines = []
lines.push('/**')
lines.push(' * 2019–2026 网络用语：由联网搜集整理，每条都带出处。')
lines.push(' *')
lines.push(' * 这个文件是「年度快照」，不再手工增删；下一年新增 lib/terms/harvest-<年份>.mjs，')
lines.push(' * 并在 dictionary.mjs 的 SOURCES 里加一行。这样每个时间段都能单独回溯。')
lines.push(' */')
lines.push("export const kind = 'era'")
lines.push("export const label = '年度新词'")
lines.push('')
lines.push('export default [')
for (const entry of kept.sort((a, b) => String(a.when ?? '').localeCompare(String(b.when ?? '')))) {
  const options = {}
  if (entry.aliases.length) options.aliases = entry.aliases
  if (entry.answer) options.answer = entry.answer
  if (entry.usage) options.usage = entry.usage
  if (entry.example) options.example = entry.example
  if (entry.warn) options.warn = entry.warn
  if (entry.when) options.when = entry.when
  options.source = entry.source
  const tail = Object.keys(options).length ? ', ' + JSON.stringify(options) : ''
  lines.push('  [' + q(entry.term) + ', ' + q(entry.meaning) + tail + '],')
}
lines.push(']')
lines.push('')

writeFileSync(outFile, lines.join('\n'), 'utf8')
console.log('已写入 ' + outFile)

// ---- 报告 ----
const reasons = {}
for (const d of dropped) reasons[d.why] = (reasons[d.why] ?? 0) + 1
console.log('\n丢弃原因：')
for (const [why, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) {
  console.log('  ' + String(n).padStart(4) + '  ' + why)
}

const sample = dropped.filter((d) => d.why.includes('太短') || d.why.includes('空话')).slice(0, 15)
if (sample.length) {
  console.log('\n需要人看的低质量条目：')
  for (const d of sample) console.log('  [' + d.file + '] ' + d.term + ' — ' + d.why)
}

console.log('\n前 20 条新词：')
for (const entry of kept.slice(0, 20)) {
  console.log('  ' + entry.term + '  ' + entry.when + '  ' + entry.meaning.slice(0, 40))
}
