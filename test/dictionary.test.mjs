/**
 * 词库自检。零依赖，node test/dictionary.test.mjs 直接跑。
 *
 * 查的是「词库有没有被改坏」，不是「功能对不对」：
 * merge 写空、字段漏掉、索引和条目对不上，都会在这里停住。
 */

import assert from 'node:assert/strict'
import { buildDictionary, normalize } from '../lib/dictionary.mjs'

const dict = buildDictionary()
const stats = dict.stats()

// 1. 词典能构建，条数没掉下来
assert.ok(Number.isFinite(stats.total), 'stats.total 必须是数字')
assert.ok(stats.total >= 1500, `词库条数异常偏低：${stats.total}`)

// 2. 每条都必须有 term 和 meaning
for (const entry of dict.entries) {
  assert.equal(typeof entry.term, 'string', 'term 必须是字符串')
  assert.ok(entry.term.trim(), 'term 不能为空')
  assert.equal(typeof entry.meaning, 'string', `「${entry.term}」缺 meaning`)
  assert.ok(entry.meaning.trim(), `「${entry.term}」meaning 为空`)
  assert.ok(Array.isArray(entry.aliases), `「${entry.term}」aliases 必须是数组`)
}

// 3. 索引自洽：每个 term 和 alias 都能通过 byKey 查回自己
for (const entry of dict.entries) {
  for (const form of [entry.term, ...entry.aliases]) {
    const key = normalize(form)
    if (!key) continue
    const bucket = dict.byKey.get(key)
    assert.ok(bucket, `索引里查不到「${form}」`)
    assert.ok(bucket.includes(entry), `「${form}」的索引里没有它自己`)
  }
}

// 4. 抽查几个标杆词，确保常见词没被 merge 弄丢
for (const term of ['yyds', '蚌埠住了', '扎啤', '对齐']) {
  const bucket = dict.byKey.get(normalize(term))
  assert.ok(bucket && bucket.length, `标杆词「${term}」查不到了`)
}

const aliases = dict.entries.reduce((n, e) => n + e.aliases.length, 0)
console.log(`ok - ${stats.total} 条 / ${dict.byKey.size} 个键 / ${aliases} 个别名`)
