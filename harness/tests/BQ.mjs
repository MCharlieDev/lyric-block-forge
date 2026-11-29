// harness/tests/BQ.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B5），函数体逐字未改。
import { J, ev } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'

/**
 * BQ：波形区音频空状态蒙版。
 *
 * 只断两件事：无音频时蒙版是唯一入口（且顶栏不再重复「未加载音频」文字）；
 * 走真实导入后蒙版必须消失。音频状态从顶栏收敛到波形区是本轮的产品决定。
 */
export default async function testBQ(cdp, checks) {
  const empty = await ev(
    cdp,
    `(function(){
      var mask = document.querySelector('[data-wave-empty]');
      var btn = mask === null ? null : mask.querySelector('[data-wave-import]');
      var header = document.querySelector('header');
      return {
        mask: mask !== null,
        btn: btn !== null,
        text: btn === null ? '' : (btn.textContent || '').trim(),
        headerText: header === null ? '' : (header.textContent || '')
      };
    })()`,
  )
  assert(
    checks,
    'BQ.a 无音频时波形区蒙版含「未加载音频 · 点击导入」，顶栏不再出现该文字',
    empty.mask === true &&
      empty.btn === true &&
      empty.text.indexOf('未加载音频') >= 0 &&
      empty.headerText.indexOf('未加载音频') < 0,
    J({ mask: empty.mask, btn: empty.btn, text: empty.text, headerText: empty.headerText }),
  )

  // BQ.b 走顶栏图标导入真实 WAV → 蒙版必须从 DOM 消失
  await setupAudio(cdp)
  const stillThere = await ev(cdp, `document.querySelector('[data-wave-empty]') !== null`)
  assert(checks, 'BQ.b 导入音频后波形区蒙版从 DOM 消失', stillThere === false, J({ stillThere }))
}
