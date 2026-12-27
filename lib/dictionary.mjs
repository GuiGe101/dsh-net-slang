/**
 * 网络用语词典：索引、查询、未知词拆解。
 *
 * 三件事：
 *   1. 把 lib/terms/*.mjs 的条目归一化成统一形状并建索引。
 *   2. lookup()  精确查一个词，附带给「没收录」时能照着做的拆解提示。
 *   3. scan()    从一段话里扫出词库认识的词 —— 用户整句扔过来时用。
 *
 * 这里只做数据，不碰 DSH 的 API；index.mjs 和 lib/tools.mjs 消费它。
 */

import * as abbr from './terms/abbr.mjs'
import * as phonetic from './terms/phonetic.mjs'
import * as meme from './terms/meme.mjs'
import * as scene from './terms/scene.mjs'
import * as era from './terms/harvest.mjs'

const SOURCES = [abbr, phonetic, meme, scene, era]

/** 去掉空白与常见标点，只留下「可比较的骨架」。 */
export function normalize(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？、,.!?~～…\-—_/\\"'“”‘’（）()【】\[\]{}<>《》:：;；·|]/g, '')
}

/** 纯 ASCII 字母 → 可能是拼音首字母缩写。 */
function looksLikeAbbr(value) {
  return /^[a-z]{2,8}$/.test(value)
}

/** 纯汉字，2–6 个字 → 可能是谐音、方言或新造词。 */
function looksLikeHan(value) {
  return /^[\u4e00-\u9fa5]{2,6}$/.test(value)
}

function toEntry(source, row) {
  const [term, meaning, options = {}] = row
  return {
    term,
    aliases: Array.isArray(options.aliases) ? options.aliases : [],
    kind: source.kind,
    kindLabel: source.label,
    meaning,
    // 接梗用：他说上半句，这里是要接的下半句。
    answer: options.answer,
    usage: options.usage,
    example: options.example,
    warn: options.warn,
    when: options.when,
    source: options.source,
  }
}

/** 建一份词典。条目按来源顺序保存，越靠前越常用（内联词表按这个顺序取）。 */
export function buildDictionary() {
  const entries = []
  const byKey = new Map()

  for (const source of SOURCES) {
    const rows = Array.isArray(source.default) ? source.default : []
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 2) continue
      const entry = toEntry(source, row)
      entries.push(entry)
      for (const key of [entry.term, ...entry.aliases]) {
        const normalized = normalize(key)
        if (!normalized) continue
        const bucket = byKey.get(normalized)
        if (bucket) {
          if (!bucket.includes(entry)) bucket.push(entry)
        } else {
          byKey.set(normalized, [entry])
        }
      }
    }
  }

  return {
    entries,
    byKey,
    /** 每个分类的条数，给 slang_lookup 的概览用。 */
    stats() {
      const byKind = {}
      for (const entry of entries) {
        byKind[entry.kindLabel] = (byKind[entry.kindLabel] ?? 0) + 1
      }
      return { total: entries.length, byKind }
    },
  }
}

/**
 * 内联词表：每个分类轮流取，保证少量条目也覆盖所有类型。
 * 返回的是条目本身，渲染交给 prompt.mjs。
 */
/**
 * 把年度词条按年份排成交错序列：先每年各取一条，再取每年的第二条……
 * 桶内从新到旧取，保证 2020 和 2026 都能轮到，而不是全被最早那几个月占满。
 */
function interleaveByYear(entries) {
  const buckets = new Map()
  for (const entry of entries) {
    const key = String(entry.when ?? '').slice(0, 4) || '9999'
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(entry)
  }
  const keys = [...buckets.keys()].sort()
  for (const key of keys) {
    buckets.get(key).sort((a, b) => String(b.when ?? '').localeCompare(String(a.when ?? '')))
  }
  const out = []
  for (let round = 0; ; round += 1) {
    let added = false
    for (const key of keys) {
      const list = buckets.get(key)
      if (round < list.length) {
        out.push(list[round])
        added = true
      }
    }
    if (!added) break
  }
  return out
}

export function pickInline(dictionary, limit) {
  const wanted = Math.max(0, Math.floor(Number(limit) || 0))
  if (wanted === 0) return []
  // 每一类轮流取一条。年度新词给双倍名额，而且按年份交错取样：
  // 全押在最新那几个月，拿到的全是年榜单词；全押在最早，又都是模型已经知道的。
  //
  // 带 answer 的条目留给 pickCallbacks：那里专门排「他起头、你接什么」。
  // 两边都取的话，同一批接梗会在系统提示里出现两遍，还把真正的年度新词挤出去。
  const lanes = SOURCES.map((source) => {
    const lane = dictionary.entries.filter((entry) => entry.kind === source.kind && !entry.answer)
    return {
      lane: source.kind === 'era' ? interleaveByYear(lane) : lane,
      weight: source.kind === 'era' ? 2 : 1,
    }
  })
  const cursor = lanes.map(() => 0)
  const out = []
  while (out.length < wanted) {
    let progressed = false
    for (let i = 0; i < lanes.length && out.length < wanted; i += 1) {
      const { lane, weight } = lanes[i]
      for (let turn = 0; turn < weight && out.length < wanted; turn += 1) {
        const index = cursor[i]
        if (index >= lane.length) break
        out.push(lane[index])
        cursor[i] = index + 1
        progressed = true
      }
    }
    if (!progressed) break
  }
  return out
}

/** 有固定下半句的梗：他起头，模型该接什么。内联速查里单独排一块。 */
export function pickCallbacks(dictionary, limit) {
  const wanted = Math.max(0, Math.floor(Number(limit) || 0))
  if (wanted === 0) return []
  const withAnswer = dictionary.entries.filter((entry) => entry.answer)
  // 优先取「老梗」——越经典的接梗越可能被用上；同一年内保持词库顺序。
  return withAnswer.slice(0, wanted)
}

/** 只留域名：模型需要的是「这条有出处」，不是一长串 URL 占 token。 */
function shortSource(url) {
  const text = String(url ?? '').trim()
  if (!text) return undefined
  try {
    return new URL(text).hostname.replace(/^www\./, '')
  } catch {
    return text.slice(0, 40)
  }
}

/** 把一条词典条目压成模型要看的形状：省掉空字段，别塞一堆 undefined。 */
export function shape(entry) {
  const out = {
    term: entry.term,
    kind: entry.kindLabel,
    meaning: entry.meaning,
  }
  if (entry.aliases.length) out.also = entry.aliases
  // 有对口的下半句就单独拎出来，模型一眼知道该接什么。
  if (entry.answer) out.answer = entry.answer
  if (entry.when) out.when = entry.when
  if (entry.usage) out.usage = entry.usage
  if (entry.example) out.example = entry.example
  if (entry.warn) out.warn = entry.warn
  const source = shortSource(entry.source)
  if (source) out.source = source
  return out
}

function dedupe(entries) {
  const seen = new Set()
  const out = []
  for (const entry of entries) {
    if (seen.has(entry)) continue
    seen.add(entry)
    out.push(entry)
  }
  return out
}

/**
 * 从一段自由文本里扫出词库认识的词。
 * 只匹配长度 ≥ 2 的写法，避免「卷」「坑」这种单字在任意句子里误命中。
 */
export function scan(dictionary, text, limit = 12) {
  const haystack = String(text ?? '').toLowerCase()
  if (!haystack.trim()) return []
  const hits = []
  for (const entry of dictionary.entries) {
    let at = -1
    for (const needle of [entry.term, ...entry.aliases]) {
      const value = String(needle).toLowerCase()
      // 两个字母的写法（DS、GG）在任意句子里的巧合太多：yyds 不该扫出 DeepSeek。
      // 英文缩写要求至少三个字母，中文仍然两个字起。
      const ascii = /^[a-z0-9]+$/.test(value)
      if (value.length < (ascii ? 3 : 2)) continue
      const found = haystack.indexOf(value)
      if (found >= 0 && (at < 0 || found < at)) at = found
    }
    if (at >= 0) hits.push({ entry, at })
  }
  // 按在原文里出现的先后返回，和读这句话的顺序一致，而不是词库顺序。
  return hits
    .sort((a, b) => a.at - b.at)
    .map((hit) => hit.entry)
    .slice(0, Math.max(1, limit))
}

/**
 * 查一个词。
 *
 * 命中顺序：精确 → 包含 → 共享汉字。都没命中时，hints 给出「照着自己拆」的步骤，
 * 而不是一句「没查到」——那正是模型卡住、然后问用户「这是什么意思」的地方。
 */
export function lookup(dictionary, rawTerm, limit = 8) {
  const query = String(rawTerm ?? '').trim()
  const key = normalize(query)
  const max = Math.max(1, Math.min(24, Math.floor(Number(limit) || 8)))
  const exact = []
  const related = []
  const hints = []

  if (!key) {
    return {
      query,
      exact: [],
      related: [],
      hints: ['查询为空：传一个具体的词，或者用 mode="scan" 把整句发过来。'],
      total: dictionary.entries.length,
    }
  }

  for (const entry of dictionary.byKey.get(key) ?? []) exact.push(entry)
  // 词形本身等于查询的排在前，靠别名命中的排在后：
  // 查「雪糕刺客」时，第一条应该是它自己，不是模板「XX刺客」。
  exact.sort((a, b) => Number(normalize(a.term) !== key) - Number(normalize(b.term) !== key))

  if (exact.length < max) {
    for (const entry of dictionary.entries) {
      if (exact.includes(entry)) continue
      // 单字母或两字母的写法（DeepSeek 的别名 DS、carry 的别名 C）会把
      // 任何含那两个字母的查询都拉进来 —— yyds 不该匹配到 DeepSeek。
      // 所以「查询里包含词条」这个方向要求词条至少和查询差不多长。
      const forms = [entry.term, ...entry.aliases]
        .map((value) => normalize(value))
        .filter((form) => form.length >= 2)
      const floor = Math.max(2, key.length - 1)
      if (forms.some((form) => form.includes(key) || (key.includes(form) && form.length >= floor))) {
        related.push(entry)
        if (exact.length + related.length >= max) break
      }
    }
  }

  // 共享汉字只对被查询的短词做联想。三个条件缺一不可：
  // 查询超过 4 个字时那是在问句子；查询里只有一个不同的汉字时（i人e人），
  // 这种「共享」等于按「人」字乱抓一堆词，比不返回更糟。
  const chars = new Set([...key].filter((ch) => /[\u4e00-\u9fa5]/.test(ch)))
  if (exact.length + related.length < 3 && key.length >= 2 && key.length <= 4 && chars.size >= 2) {
    for (const entry of dictionary.entries) {
      if (exact.includes(entry) || related.includes(entry)) continue
      const form = normalize(entry.term)
      let shared = 0
      for (const ch of chars) if (form.includes(ch)) shared += 1
      if (shared >= Math.min(2, chars.size)) {
        related.push(entry)
        if (exact.length + related.length >= max) break
      }
    }
  }

  if (!exact.length) {
    if (looksLikeAbbr(key)) {
      hints.push('像拼音首字母缩写：把每个字母当成一个汉字的声母去还原整句，再看是否读得通。')
      hints.push('同一串字母常有两个不相干的意思（例如 op、dd），按上下文选一个，别混用。')
    } else if (looksLikeHan(key)) {
      hints.push('像谐音或方言：按读音找常见词（蚌埠住了＝绷不住了、尊嘟假嘟＝真的假的）。')
      hints.push('也可能是倒读、缩写拼接或某个圈的内部说法；看不懂时按语气处理，不要要求对方解释。')
    } else {
      hints.push('不是纯缩写也不是纯汉字：拆成片段分别查，或把整句用 mode="scan" 扫一遍。')
    }
    hints.push('词库没收录不代表不可理解：按上下文定它的语气（夸、骂、吐槽、催促、玩笑），照常回应。')
  }

  return {
    query,
    exact: dedupe(exact).slice(0, max),
    // 一句话里同时出现几个词时，按它们在原句里的先后排，读起来才对得上。
    related: dedupe(related)
      .sort((a, b) => {
        const at = (entry) => {
          const forms = [entry.term, ...entry.aliases].map((value) => normalize(value)).filter(Boolean)
          let best = -1
          for (const form of forms) {
            const found = key.indexOf(form)
            if (found >= 0 && (best < 0 || found < best)) best = found
          }
          return best < 0 ? Number.MAX_SAFE_INTEGER : best
        }
        return at(a) - at(b)
      })
      .slice(0, max),
    hints,
    total: dictionary.entries.length,
  }
}
