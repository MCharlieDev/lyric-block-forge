// harness 测试共享工具：原 run.mjs tests 区的 17 项非 test 顶层定义（文件树重构 · 轮 4 · B0 抽出）。
// 只做搬运，函数体逐字未改；依赖一律来自 lib/，不在此重复定义。
import { ev, J, sleep } from '../lib/cdp.mjs'
import { reset } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'
import { setView } from '../lib/gestures.mjs'

/** 去掉空行后的导出文本行。 */
export function exportRows(text) {
  return text.split(/\r?\n/).filter((s) => s.trim() !== '')
}

/** 去掉行首 [..] 行级标签与全部 <..> 字级标签，仅留文本（用于按文本匹配行）。 */
export function stripTags(row) {
  return row.replace(/^(\[[^\]]*\])+/, '').replace(/<[^>]+>/g, '')
}

/** 三位小数 mm:ss.mmm（与 formatTimestamp(ms, 1) 同口径）。 */
export function fmt3(ms) {
  const total = Math.round(ms)
  const p = (n, w) => String(n).padStart(w, '0')
  const m = Math.floor(total / 60000)
  const s = Math.floor((total % 60000) / 1000)
  const frac = total % 1000
  return `${p(m, 2)}:${p(s, 2)}.${p(frac, 3)}`
}

/** 打开第 index 行的行操作弹窗并等一帧。 */
export async function openLineSheet(cdp, index) {
  await ev(cdp, `__lrc.openSheet(${index})`)
  await sleep(200)
}

/** 浮点近似相等。 */
export function closeTo(a, b, t = 1e-6) {
  return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= t
}

/** 只开网格吸附（隔离播放头 / 其他行时间戳两个目标）。 */
export const SNAP_GRID_ONLY = { snapEnabled: true, snapToPlayhead: false, snapToLineTimes: false, snapToGrid: true }

/** 只吸「其他行时间戳」。 */
export const SNAP_LINE_ONLY = { snapEnabled: true, snapToPlayhead: false, snapToLineTimes: true, snapToGrid: false }

/** 总开关关掉、但分目标网格仍显式 true（验证总开关优先）。 */
export const SNAP_OFF_GRID_ON = { snapEnabled: false, snapToPlayhead: false, snapToLineTimes: false, snapToGrid: true }

/** 音量控件中心点（原生 wheel 需落在 label 内才会被监听器收到）。 */
export async function volumePoint(cdp) {
  const r = await ev(cdp, '__lrc.volumeControlRect()')
  if (!r || !(r.width > 0)) throw new Error('no volume control')
  return { x: Math.round(r.x), y: Math.round(r.y) }
}

/**
 * 吸附用例前置：清空持久化 → 重载（拿干净默认）→ 导入音频（durationMs>0，
 * 否则 setView 的起点会被夹到 0）→ 应用吸附设置 → 绝对设定视口。
 * 返回运行时现算的 pixelsPerMs（P）/ 视口宽（W）/ 实际起点。
 */
export async function setupSnapCase(cdp, patch, startMs, visibleMs) {
  await ev(cdp, `localStorage.removeItem('lrc-editor:lrc-editor/settings')`)
  await reset(cdp)
  await setupAudio(cdp)
  if (patch) await ev(cdp, `__lrc.updateSettings(${J(patch)})`)
  await sleep(60)
  await setView(cdp, startMs, visibleMs)
  const info = await ev(cdp, '__lrc.viewInfo()')
  return { P: info.pixelsPerMs, W: info.viewportWidthPx, startMs: info.startMs }
}

/** 默认设置（吸附四项 = T/T/T/F，网格关）+ 音频 + 视口。 */
export async function setupSnapDefault(cdp, startMs, visibleMs) {
  return setupSnapCase(cdp, null, startMs, visibleMs)
}

/** 打开设置面板（先清空持久化后重载，确保默认值 + 面板初始关闭）。 */
export async function ensureSettings(cdp) {
  await ev(cdp, `localStorage.removeItem('lrc-editor:lrc-editor/settings')`)
  await reset(cdp)
  const opened = await ev(cdp, '__lrc.openSettings()')
  await sleep(80)
  return opened
}

/**
 * 按控件类型设置某一项：checkbox（click 到目标态）/ select（原型 setter + change）/
 * number / text（原型 setter + input）。返回控件当前值。
 */
export async function setSettingsControl(cdp, id, value) {
  return ev(
    cdp,
    `(function(){
      var item = document.querySelector('[data-settings-item="${id}"]');
      if (!item) return 'no-item';
      var cb = item.querySelector('input[type="checkbox"]');
      if (cb) { if (cb.checked !== (${J(value)} === true)) cb.click(); return cb.checked; }
      var sel = item.querySelector('select');
      if (sel) {
        var setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, ${J(String(value))});
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return sel.value;
      }
      var num = item.querySelector('input[type="number"]');
      if (num) { __lrc._setNativeValue(num, ${J(String(value))}); return num.value; }
      var txt = item.querySelector('input[type="text"]');
      if (txt) { __lrc._setNativeValue(txt, ${J(String(value))}); return txt.value; }
      return 'no-control';
    })()`,
  )
}

// 项集合的单一期望来源在此：按 SettingsMenu 的 SECTIONS 渲染顺序枚举（搜索清空时全部可见）。
// 比较用「排序后集合相等」（顺序不敏感），失败时 detail 打出多出/缺少的 id。
export const SETTINGS_ALL_ITEM_IDS = [
  'bilingualEnabled', 'bilingualSeparator', 'primaryLanguage', 'mergeToleranceMs', 'metadataPrefixMode',
  'closeDialogOnBackdropClick', 'confirmMajorChange',
  'timestampPrecisionMs',
  'followResumeMode', 'pauseAudioOnPan', 'pauseAudioOnSeek',
  'snapEnabled', 'snapToPlayhead', 'snapToLineTimes', 'snapToGrid',
]

/** 主文本框写入（React 受控：原生 setter + input 事件）。 */
export async function setPrimaryText(cdp, value) {
  return ev(
    cdp,
    `__lrc._setNativeValue(document.querySelector('[role="dialog"] [data-primary-text]'), ${J(value)})`,
  )
}

/** 确认框里的后果文案（li / 单条 p 的文本数组）。 */
export async function confirmTexts(cdp) {
  return ev(
    cdp,
    `Array.from(document.querySelectorAll('[data-confirm-dialog] li, [data-confirm-dialog] p')).map(function (el) { return (el.textContent || '').trim(); })`,
  )
}

/** `mm:ss.mmm` → 毫秒；解析失败返回 null（仅测试内使用）。 */
export function timecodeMs(text) {
  const m = /^(\d+):(\d{2})\.(\d{3})$/.exec(String(text == null ? '' : text).trim())
  if (!m) return null
  return (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number(m[3])
}
