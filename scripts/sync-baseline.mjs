#!/usr/bin/env node
/**
 * 基线自动同步：跑三条验收命令，把实测数字写回「唯一出处」。
 *
 * 写入目标（只有这两处）：
 *   1. docs/交接文档.md §7 —— harness 三数 / vitest 通过数 / tsc 退出码 / vitest 分组明细
 *   2. README.md —— 徽章 tests-N、质量基线段的三行
 *
 * 其余地方（协作规程、轮次文档、任务书）一律引用交接文档 §7，本脚本不碰。
 *
 * 用法：
 *   npm run baseline:sync                # 跑三条命令并写盘
 *   npm run baseline:sync -- --dry-run   # 只打印将要写什么，不动文件
 *   npm run baseline:sync -- --only=harness
 *   npm run baseline:sync -- --no-run    # 不跑命令，仅用上次日志重算（harness/.tmp/sync-baseline/）
 *
 * 退出码：0 = 三条全绿且文档已同步；1 = 有失败（数字照写，标红字）或解析失败。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TMP = process.env.SYNC_BASELINE_TMP || path.join(ROOT, 'harness', '.tmp', 'sync-baseline')
const HANDOFF = process.env.SYNC_BASELINE_HANDOFF || path.join(ROOT, 'docs', '交接文档.md')
const README = process.env.SYNC_BASELINE_README || path.join(ROOT, 'README.md')

const argv = process.argv.slice(2)
const DRY = argv.includes('--dry-run')
const NO_RUN = argv.includes('--no-run')
const ONLY = (argv.find((a) => a.startsWith('--only=')) || '').slice('--only='.length)

const wants = (name) => !ONLY || ONLY === name

// ── 文件读写（保留原文件行尾；本仓库 docs/交接文档.md 是 LF，README.md 是 CRLF）──────
function readDoc(file) {
  const raw = readFileSync(file, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  return { file, lines: raw.split(/\r?\n/), eol }
}
function writeDoc(doc, label) {
  const out = doc.lines.join(doc.eol)
  const before = readFileSync(doc.file, 'utf8')
  if (before === out) {
    console.log(`  · ${label}：无变化`)
    return false
  }
  if (DRY) {
    console.log(`  · ${label}：--dry-run，未写盘`)
    return false
  }
  writeFileSync(doc.file, out, 'utf8')
  console.log(`  · ${label}：已写盘`)
  return true
}

// 按「行首特征」定位唯一一行；找不到 / 多行命中都直接抛，避免误改别处。
function findLine(doc, pred, what) {
  const hits = []
  doc.lines.forEach((l, i) => {
    if (pred(l)) hits.push(i)
  })
  if (hits.length !== 1) {
    throw new Error(`在 ${path.basename(doc.file)} 中定位「${what}」失败：命中 ${hits.length} 行（期望 1）`)
  }
  return hits[0]
}

function sub(text, re, repl, what) {
  const hits = text.match(new RegExp(re.source, 'g'))
  if (!hits || hits.length !== 1) {
    throw new Error(`替换「${what}」失败：${re} 命中 ${hits ? hits.length : 0} 次（期望 1）`)
  }
  return text.replace(re, repl)
}

// ── 跑命令（输出落 harness/.tmp，既能看到实时进度又能事后解析）─────────────────────
function run(cmd, logName) {
  mkdirSync(TMP, { recursive: true })
  const log = path.join(TMP, logName)
  if (NO_RUN) {
    if (!existsSync(log)) throw new Error(`--no-run 需要已有日志：${log}`)
    console.log(`  · 复用日志 ${path.relative(ROOT, log)}`)
    return { status: 0, out: readFileSync(log, 'utf8') }
  }
  console.log(`\n▶ ${cmd}`)
  const r = spawnSync(`${cmd} > "${log}" 2>&1`, { cwd: ROOT, shell: true, stdio: 'inherit' })
  const out = existsSync(log) ? readFileSync(log, 'utf8') : ''
  if (!out.trim()) console.log(out)
  return { status: r.status ?? 1, out, log }
}

// ── 三条命令 ─────────────────────────────────────────────────────────────────
function measureTsc() {
  const r = run('npx tsc -b --noEmit', 'tsc.log')
  if (r.out.trim()) console.log(r.out.trim().split('\n').slice(-20).join('\n'))
  console.log(`  tsc 退出码 ${r.status}`)
  return r.status
}

function measureVitest() {
  const jsonPath = path.join(TMP, 'vitest.json')
  const r = run(
    `npx vitest run --reporter=default --reporter=json --outputFile.json="${jsonPath}"`,
    'vitest.log',
  )
  const tail = r.out.trim().split('\n').slice(-8).join('\n')
  if (tail) console.log(tail)
  if (!existsSync(jsonPath)) throw new Error(`vitest 未产出 JSON 报告：${jsonPath}`)
  const report = JSON.parse(readFileSync(jsonPath, 'utf8'))
  const suites = (report.testResults || []).map((s) => ({
    name: path.basename(s.name).replace(/\.test\.tsx?$/, ''),
    count: (s.assertionResults || []).length,
  }))
  const total = report.numTotalTests ?? suites.reduce((a, s) => a + s.count, 0)
  const failed = report.numFailedTests ?? 0
  console.log(`  vitest ${total - failed}/${total} 通过，${failed} 失败，${suites.length} 个文件`)
  return { total, failed, suites }
}

function measureHarness() {
  const r = run('npm run harness', 'harness.log')
  const m = r.out.match(/断言总数 (\d+)，通过 (\d+)，失败 (\d+)/)
  if (!m) throw new Error('harness 输出里没找到「断言总数 N，通过 P，失败 F」，不能写盘')
  const groups = []
  for (const g of r.out.matchAll(/^\s+-- ([\w.]+): (\d+)\/(\d+) 通过$/gm)) {
    groups.push({ id: g[1], pass: Number(g[2]), total: Number(g[3]) })
  }
  const total = Number(m[1])
  const passed = Number(m[2])
  const failed = Number(m[3])
  console.log(`  harness ${passed}/${total}，${failed} 失败${groups.length ? `，${groups.length} 组` : ''}`)
  return { total, passed, failed, groups }
}

// ── 写交接文档 §7 ────────────────────────────────────────────────────────────
function syncHandoff(meas) {
  const doc = readDoc(HANDOFF)
  const changes = []

  if (meas.harness) {
    const i = findLine(doc, (l) => l.startsWith('- **Harness**：**'), 'Harness 基线行')
    const before = doc.lines[i]
    doc.lines[i] = sub(
      before,
      /\*\*\d+ 断言 \/ \d+ 过 \/ \d+ 失败\*\*/,
      `**${meas.harness.total} 断言 / ${meas.harness.passed} 过 / ${meas.harness.failed} 失败**`,
      'Harness 三数',
    )
    if (doc.lines[i] !== before) changes.push(`H${i + 1} Harness：${before.match(/\*\*\d+ 断言[^*]*\*\*/)?.[0]} → ${doc.lines[i].match(/\*\*\d+ 断言[^*]*\*\*/)?.[0]}`)
    // 分组数字对账：正文里写了「BI 23/23」这种分组的，与实测不符就提醒（不自动改写正文，那是说明文字）
    for (const g of meas.harness.groups) {
      const seen = doc.lines[i].match(new RegExp(`(^|[^A-Za-z])${g.id.replace(/\./g, '\\.')} (\\d+)/(\\d+)`))
      if (!seen) continue
      if (Number(seen[2]) !== g.total || Number(seen[3]) !== g.total) {
        console.log(`  ! 分组 ${g.id} 实测 ${g.total}/${g.total}，正文写的是 ${seen[2]}/${seen[3]} —— 请手动核对正文描述`)
      }
    }
  }

  if (meas.vitest) {
    const { total, failed, suites } = meas.vitest
    const i = findLine(doc, (l) => l.startsWith('- **vitest**：'), 'vitest 基线行')
    const before = doc.lines[i]
    const red = failed === 0 ? '0 红字' : `${failed} 红字（待清）`
    doc.lines[i] = `- **vitest**：**${total - failed}/${total}（${red}）**。`
    if (doc.lines[i] !== before) changes.push(`H${i + 1} vitest：${before.replace(/^- /, '')} → ${doc.lines[i].replace(/^- /, '')}`)

    const j = findLine(doc, (l) => l.startsWith('分组明细（vitest）：'), 'vitest 分组明细行')
    const beforeJ = doc.lines[j]
    const prevOrder = [...doc.lines[j].matchAll(/([\w.-]+) \d+/g)].map((m) => m[1])
    const map = new Map(suites.map((s) => [s.name, s.count]))
    const order = [...prevOrder.filter((n) => map.has(n)), ...[...map.keys()].filter((n) => !prevOrder.includes(n))]
    for (const n of prevOrder) if (!map.has(n)) console.log(`  ! 分组明细里的「${n}」本轮没跑出来，已从明细中移除`)
    const sum = order.reduce((a, n) => a + map.get(n), 0)
    const detail = order.map((n) => `${n} ${map.get(n)}`).join(' + ')
    doc.lines[j] =
      `分组明细（vitest）：${detail}；${order.length} 项之和（${sum}）必须等于上一行 vitest 总数，任一项变动须同步核对。`
    if (sum !== total) console.log(`  ! 分组之和 ${sum} ≠ vitest 总数 ${total}`)
    if (doc.lines[j] !== beforeJ) changes.push(`H${j + 1} 分组明细：${order.length} 项 / 合计 ${sum}`)
  }

  if (meas.tsc !== undefined) {
    const i = findLine(doc, (l) => l.startsWith('- **tsc**：'), 'tsc 基线行')
    const before = doc.lines[i]
    doc.lines[i] = sub(before, /退出码 \*\*-?\d+\*\*/, `退出码 **${meas.tsc}**`, 'tsc 退出码')
    if (doc.lines[i] !== before) changes.push(`H${i + 1} tsc：退出码 ${meas.tsc}`)
  }

  console.log('\n交接文档 §7：')
  changes.length ? changes.forEach((c) => console.log(`  · ${c}`)) : console.log('  · 数字未变')
  return writeDoc(doc, 'docs/交接文档.md')
}

// ── 写 README ────────────────────────────────────────────────────────────────
function syncReadme(meas) {
  const doc = readDoc(README)
  const changes = []
  const note = (i, oldText, newText) => changes.push(`R${i + 1}：${oldText} → ${newText}`)

  if (meas.vitest && meas.harness) {
    const i = findLine(doc, (l) => /tests-\d+%20passed/.test(l), 'tests 徽章')
    const before = doc.lines[i]
    const sum = meas.vitest.total + meas.harness.total
    doc.lines[i] = sub(before, /tests-\d+%20passed/, `tests-${sum}%20passed`, 'tests 徽章')
    if (doc.lines[i] !== before) note(i, `tests-${before.match(/tests-(\d+)%20passed/)[1]}`, `tests-${sum}`)
  }

  if (meas.tsc !== undefined) {
    const i = findLine(doc, (l) => l.startsWith('- `tsc -b --noEmit` 退出码'), 'README tsc 行')
    const before = doc.lines[i]
    doc.lines[i] = sub(before, /退出码 \d+/, `退出码 ${meas.tsc}`, 'README tsc 退出码')
    if (doc.lines[i] !== before) note(i, before.replace(/^- /, ''), doc.lines[i].replace(/^- /, ''))
  }

  if (meas.vitest) {
    const i = findLine(doc, (l) => l.startsWith('- `vitest` '), 'README vitest 行')
    const before = doc.lines[i]
    const { total, failed } = meas.vitest
    doc.lines[i] = sub(before, /`vitest` \d+ \/ \d+ 通过/, `\`vitest\` ${total - failed} / ${total} 通过`, 'README vitest 数')
    if (doc.lines[i] !== before) note(i, before.replace(/^- /, ''), doc.lines[i].replace(/^- /, ''))
  }

  if (meas.harness) {
    const i = findLine(doc, (l) => l.startsWith('- `harness` '), 'README harness 行')
    const before = doc.lines[i]
    const { total, passed, failed } = meas.harness
    doc.lines[i] = sub(
      before,
      /`harness` \d+ \/ \d+ 通过，\d+ 失败/,
      `\`harness\` ${passed} / ${total} 通过，${failed} 失败`,
      'README harness 数',
    )
    if (doc.lines[i] !== before) note(i, before.replace(/^- /, ''), doc.lines[i].replace(/^- /, ''))
  }

  console.log('\nREADME：')
  changes.length ? changes.forEach((c) => console.log(`  · ${c}`)) : console.log('  · 数字未变')
  return writeDoc(doc, 'README.md')
}

// ── 主流程 ───────────────────────────────────────────────────────────────────
const meas = {}
let bad = false
try {
  if (wants('tsc')) meas.tsc = measureTsc()
  if (wants('vitest')) meas.vitest = measureVitest()
  if (wants('harness')) meas.harness = measureHarness()

  if (meas.tsc !== undefined && meas.tsc !== 0) bad = true
  if (meas.vitest && meas.vitest.failed > 0) bad = true
  if (meas.harness && meas.harness.failed > 0) bad = true

  const wroteHandoff = syncHandoff(meas)
  const wroteReadme = syncReadme(meas)

  console.log('\n────────────────────────────────')
  console.log(
    `基线：tsc ${meas.tsc ?? '—'} · vitest ${meas.vitest ? `${meas.vitest.total - meas.vitest.failed}/${meas.vitest.total}` : '—'} · harness ${meas.harness ? `${meas.harness.passed}/${meas.harness.total}` : '—'}`,
  )
  if (DRY) console.log('（--dry-run：以上仅打印，未写盘）')
  else if (!wroteHandoff && !wroteReadme) console.log('文档已是最新，无改动。')
  process.exitCode = bad ? 1 : 0
} catch (err) {
  console.error(`\n✗ ${err.message}`)
  process.exitCode = 1
}
