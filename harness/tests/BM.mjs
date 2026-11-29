// harness/tests/BM.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B4），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'

/**
 * BM：Word 导入接线冒烟。
 *
 * 只断 UI 层契约：真实点击「导入」菜单项后，`pickFile` 挂到 body 上的隐藏
 * `<input type="file">` 的 `accept` 必须含 `.docx`。真的上传 `.docx` 需要
 * 手搓 zip fixture，成本高且解析细节（表格 / 文本框）靠人工目测，故不做。
 */
export default async function testBM(cdp, checks) {
  const opened = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-topbar-import]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(60)
  const clicked = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-import-text]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(80)

  const accept = await ev(
    cdp,
    `(function(){var list=document.querySelectorAll('input[type=file]');var el=list[list.length-1];return el?el.accept:null})()`,
  )
  assert(checks, 'BM.a 菜单项可点击并触发文件选择', opened === true && clicked === true, J({ opened, clicked }))
  assert(
    checks,
    'BM.b accept 含 .docx / .lrc / .txt',
    typeof accept === 'string' &&
      accept.indexOf('.docx') >= 0 &&
      accept.indexOf('.lrc') >= 0 &&
      accept.indexOf('.txt') >= 0,
    J(accept),
  )

  // 清理：移除本次点击创建的隐藏 input（其 pickFile 仍在等待 change 事件，页面重载即弃）
  await ev(
    cdp,
    `(function(){var list=document.querySelectorAll('input[type=file]');if(list.length){list[list.length-1].remove()}return list.length})()`,
  )
}
