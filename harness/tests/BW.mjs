// harness/tests/BW.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B7），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, mouse, reset } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'
import { setView, touch, touchEnd, touchMove, touchStart, viewGeom, viewStart } from '../lib/gestures.mjs'
import { openLineSheet } from './_shared.mjs'

// BW：移动端触屏手势（单指平移 / 滑条命中区 / 双指捏合 / 页面不缩放 / 桌面零变化）
export default async function testBW(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }
  const WAVE_RECT = `(function(){
    var el = document.querySelector('[data-waveform-layer]');
    if (el === null) return null;
    var r = el.getBoundingClientRect();
    return {
      left: r.left, top: r.top, width: r.width, height: r.height,
      cx: r.left + r.width / 2, cy: r.top + r.height / 2
    };
  })()`

  // 歌词块栏内的空白命中点（不在块 / 按钮 / 滚动条上）——网格扫描，避开播放头等覆盖层
  const LYRIC_BLANK = `(function(){
    var track = document.querySelector('[data-lyric-track]');
    if (track === null) return null;
    var r = track.getBoundingClientRect();
    var xMin = r.left + 120, xMax = r.right - 20;
    var yMin = r.top + 8, yMax = r.bottom - 8;
    if (xMax <= xMin || yMax <= yMin) return null;
    var cols = 16, rows = 6;
    for (var row = 0; row < rows; row++) {
      for (var col = 0; col < cols; col++) {
        var x = xMin + ((xMax - xMin) * col) / (cols - 1);
        var y = yMin + ((yMax - yMin) * row) / (rows - 1);
        var el = document.elementFromPoint(x, y);
        if (el === null) continue;
        if (el.closest('[data-lyric-block]')) continue;
        if (el.closest('button')) continue;
        if (el.closest('[data-timeline-scrollbar]')) continue;
        if (!el.closest('[data-lyric-track]')) continue;
        return { x: Math.round(x), y: Math.round(y) };
      }
    }
    return null;
  })()`

  /** 等触屏惯性收敛（连续 3 次采样位移 < 0.5ms），避免上一个子用例的惯性污染下一个。 */
  async function settleView(cdp, maxMs = 2500) {
    let last = null
    let stable = 0
    const t0 = Date.now()
    while (Date.now() - t0 < maxMs) {
      const v = await viewStart(cdp)
      if (last !== null && Math.abs(v - last) < 0.5) {
        stable += 1
        if (stable >= 3) return v
      } else {
        stable = 0
      }
      last = v
      await sleep(70)
    }
    return last
  }

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    await sleep(250)
    await setupAudio(cdp)

    const wave = await ev(cdp, WAVE_RECT)
    if (wave === null) throw new Error('no [data-waveform-layer]')
    // 任务书要求：回报 375×667 下波形层可点高度实测值（<40px 先报，不自行扩到歌词轨）
    console.log(`  [INFO] BW 375×667 [data-waveform-layer] 可点高度 = ${Math.round(wave.height)}px`)
    const tx = Math.round(wave.cx)
    const ty = Math.round(wave.cy)

    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await sleep(120)

    // BW.a / BW.b：单指横拖波形（向左 → viewStart 增大；本轮方向取反后与滚动条拇指相反），3 次 move 逐次采样
    const aSetup = await setView(cdp, 0, 6000)
    const ppms0 = aSetup.info.pixelsPerMs
    const a0 = await viewStart(cdp)
    const aSamples = []
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    for (let i = 1; i <= 3; i += 1) {
      await touchMove(cdp, [{ x: tx - 30 * i, y: ty, id: 1 }])
      aSamples.push(await viewStart(cdp))
    }
    await touchEnd(cdp)
    await sleep(120)
    const a1 = await viewStart(cdp)
    const aEff = aSamples.filter((v, i) => v > (i === 0 ? a0 : aSamples[i - 1]) + 0.5).length
    assert(
      checks,
      'BW.a 触摸横拖波形 → viewStartMs 位移 ≥ 40px 等效，且 3 次 move 中 ≥2 次生效',
      aEff >= 2 && (a1 - a0) * ppms0 >= 40,
      `eff=${aEff}, dxPx=${((a1 - a0) * ppms0).toFixed(1)}`,
    )
    const aInfo = await viewGeom(cdp)
    assert(
      checks,
      'BW.b 触摸横拖波形不改 pixelsPerMs（纯平移）',
      Math.abs(aInfo.pixelsPerMs - ppms0) / ppms0 <= 0.01,
      `${ppms0} -> ${aInfo.pixelsPerMs}`,
    )

    // BW.c：触摸拖拇指 → 位移达「手指距离 ÷ factor」的 80% 以上
    await settleView(cdp)
    const cSetup = await setView(cdp, 0, 6000)
    const c0 = await viewStart(cdp)
    const cInfo = cSetup.info
    const factor = Math.min(1, cInfo.viewportWidthPx / (cInfo.durationMs * cInfo.pixelsPerMs))
    const th = await ev(cdp, '__lrc.scrollbarThumbRect()')
    if (th === null) throw new Error('no scrollbar thumb')
    const hx = Math.round(th.x)
    const hy = Math.round(th.y)
    await touchStart(cdp, [{ x: hx, y: hy, id: 1 }])
    for (let i = 1; i <= 3; i += 1) {
      await touchMove(cdp, [{ x: hx + 20 * i, y: hy, id: 1 }])
    }
    await touchEnd(cdp)
    await sleep(120)
    const c1 = await viewStart(cdp)
    const cScrollPx = (c1 - c0) * cInfo.pixelsPerMs
    const cExpectPx = 60 / factor
    assert(
      checks,
      'BW.c 触摸拖拇指 → 滚动位移达「距离 ÷ factor」的 80% 以上（修复前只走 16px 且 cancel）',
      factor > 0 && factor < 1 && cScrollPx >= cExpectPx * 0.8,
      `scrollPx=${cScrollPx.toFixed(1)} / expect=${cExpectPx.toFixed(1)} (factor=${factor.toFixed(4)})`,
    )

    // BW.d：双指距离 60 → 120（2×）→ pixelsPerMs 2×（容差 ±10%）
    const dSetup = await setView(cdp, 0, 6000)
    const dP0 = dSetup.info.pixelsPerMs
    await touchStart(cdp, [
      { x: tx - 30, y: ty, id: 1 },
      { x: tx + 30, y: ty, id: 2 },
    ])
    await touchMove(cdp, [
      { x: tx - 40, y: ty, id: 1 },
      { x: tx + 40, y: ty, id: 2 },
    ])
    await touchMove(cdp, [
      { x: tx - 50, y: ty, id: 1 },
      { x: tx + 50, y: ty, id: 2 },
    ])
    await touchMove(cdp, [
      { x: tx - 60, y: ty, id: 1 },
      { x: tx + 60, y: ty, id: 2 },
    ])
    await sleep(80)
    const dP1 = (await viewGeom(cdp)).pixelsPerMs
    // 页面缩放会改 visualViewport.scale / innerWidth，必须在双指仍按下时读取
    const viewport = await ev(
      cdp,
      `({ scale: window.visualViewport ? window.visualViewport.scale : null, innerWidth: window.innerWidth })`,
    )
    await touchEnd(cdp)
    await sleep(120)
    const dRatio = dP1 / dP0
    assert(
      checks,
      'BW.d 双指距离 2× → pixelsPerMs 2×（容差 ±10%）',
      dRatio >= 1.8 && dRatio <= 2.2,
      `ratio=${dRatio.toFixed(3)} (${dP0} -> ${dP1})`,
    )
    assert(
      checks,
      'BW.e 捏合后页面未缩放：visualViewport.scale === 1 且 innerWidth === 375',
      viewport !== null && viewport.scale === 1 && viewport.innerWidth === 375,
      J(viewport),
    )

    // ---- BW.g ~ BW.k：歌词空白热区 / 方向 / 速度惯性 / 打断 / 轻点清空选中 ----
    // 页面侧采样探针：只记录 touch pointermove 的 clientX / timeStamp，供判速数字复算（不动业务逻辑）
    await ev(
      cdp,
      `(function(){
        window.__bwSamples = [];
        window.__bwRecord = function(e){
          if (e.pointerType !== 'touch') return;
          window.__bwSamples.push({ x: e.clientX, t: e.timeStamp });
          if (window.__bwSamples.length > 40) window.__bwSamples.shift();
        };
        document.addEventListener('pointermove', window.__bwRecord, true);
        document.addEventListener('pointerdown', function(e){
          if (e.pointerType === 'touch') window.__bwSamples = [];
        }, true);
      })()`,
    )
    const bwSamples = () => ev(cdp, 'window.__bwSamples || []')
    /** 用页面侧样本复算最近两帧的手指速度（px/ms，与业务判速同源）。 */
    const lastVelocity = (list) => {
      if (!Array.isArray(list) || list.length < 2) return 0
      const a = list[list.length - 2]
      const b = list[list.length - 1]
      return b.t === a.t ? 0 : (b.x - a.x) / (b.t - a.t)
    }

    // BW.g：歌词块栏空白横拖 80px → 视口位移 ≥ 60px 等效，且选中状态不变
    await settleView(cdp)
    const gSetup = await setView(cdp, 0, 6000)
    const gPpms = gSetup.info.pixelsPerMs
    await ev(cdp, '__lrc.store.getState().selectLine(__lrc.ids()[0])')
    await sleep(80)
    const gSel0 = await ev(cdp, '__lrc.sel()')
    const gBlank = await ev(cdp, LYRIC_BLANK)
    if (gBlank === null) throw new Error('no blank point in [data-lyric-track]')
    const g0 = await viewStart(cdp)
    await touchStart(cdp, [{ x: gBlank.x, y: gBlank.y, id: 1 }])
    for (let i = 1; i <= 4; i += 1) {
      await touchMove(cdp, [{ x: gBlank.x - 20 * i, y: gBlank.y, id: 1 }])
    }
    await touchEnd(cdp)
    await sleep(120)
    const g1 = await viewStart(cdp)
    const gSel1 = await ev(cdp, '__lrc.sel()')
    const gDxPx = Math.abs(g1 - g0) * gPpms
    const gSelSame =
      gSel0.lineIds.join(',') === gSel1.lineIds.join(',') && gSel1.lineIds.length === 1
    assert(
      checks,
      'BW.g 歌词块栏空白横拖 80px → 视口位移 ≥ 60px 等效，且选中不变',
      gDxPx >= 60 && gSelSame,
      `dxPx=${gDxPx.toFixed(1)}, sel=${gSel0.lineIds.join(',')} -> ${gSel1.lineIds.join(',') || '(empty)'}`,
    )

    // BW.h：方向取反 —— 向左拖（dx<0）→ startMs 增大
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    const h0 = await viewStart(cdp)
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    await touch(cdp, 'touchMove', [{ x: tx - 40, y: ty, id: 1 }])
    await sleep(50)
    const hMid = await viewStart(cdp)
    await touch(cdp, 'touchMove', [{ x: tx - 80, y: ty, id: 1 }])
    await sleep(50)
    const h1 = await viewStart(cdp)
    await touchEnd(cdp)
    assert(
      checks,
      'BW.h 手指左滑（dx<0）→ startMs 增大（方向与滚动条拇指相反）',
      hMid > h0 + 0.5 && h1 > hMid + 0.5,
      `${Math.round(h0)} -> ${Math.round(hMid)} -> ${Math.round(h1)}`,
    )

    // BW.i：惯性 —— 快甩 3 次（两帧各 -60px、间隔 16ms）vs 慢拖 1 次（同样 120px、间隔 200ms）
    const iSetup = await setView(cdp, 0, 6000)
    const ippms = iSetup.info.pixelsPerMs
    const fastExtras = []
    const fastVs = []
    for (let n = 0; n < 3; n += 1) {
      await settleView(cdp)
      await setView(cdp, 0, 6000)
      await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
      await touch(cdp, 'touchMove', [{ x: tx - 60, y: ty, id: 1 }])
      await sleep(16)
      await touch(cdp, 'touchMove', [{ x: tx - 120, y: ty, id: 1 }])
      await sleep(16)
      const samples = await bwSamples()
      await touchEnd(cdp)
      const rel = await viewStart(cdp)
      await sleep(400)
      const fin = await viewStart(cdp)
      fastExtras.push((fin - rel) * ippms)
      fastVs.push(lastVelocity(samples))
      console.log(
        `  [INFO] BW.i 快甩#${n + 1} v=${fastVs[n].toFixed(2)}px/ms 额外位移=${fastExtras[n].toFixed(1)}px`,
      )
    }
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    await touch(cdp, 'touchMove', [{ x: tx - 60, y: ty, id: 1 }])
    await sleep(200)
    await touch(cdp, 'touchMove', [{ x: tx - 120, y: ty, id: 1 }])
    await sleep(200)
    const slowSamples = await bwSamples()
    await touchEnd(cdp)
    const iSlowRel = await viewStart(cdp)
    await sleep(400)
    const iSlowFin = await viewStart(cdp)
    const slowExtraPx = (iSlowFin - iSlowRel) * ippms
    console.log(
      `  [INFO] BW.i 慢拖 v=${lastVelocity(slowSamples).toFixed(2)}px/ms 额外位移=${slowExtraPx.toFixed(1)}px`,
    )
    assert(
      checks,
      'BW.i 快甩额外位移 > 20px（3 次），慢拖额外位移 < 8px',
      fastExtras.every((px) => px > 20) && slowExtraPx < 8,
      `fast=[${fastExtras.map((px) => px.toFixed(1)).join(', ')}], slow=${slowExtraPx.toFixed(1)}, v=[${fastVs.map((v) => v.toFixed(2)).join(', ')}]`,
    )

    // BW.j：甩动中第二次 pointerdown → 惯性立刻停
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    const jPpms = (await viewGeom(cdp)).pixelsPerMs
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    await touch(cdp, 'touchMove', [{ x: tx - 60, y: ty, id: 1 }])
    await sleep(16)
    await touch(cdp, 'touchMove', [{ x: tx - 120, y: ty, id: 1 }])
    await sleep(16)
    await touchEnd(cdp)
    await sleep(80)
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    const j0 = await viewStart(cdp)
    await sleep(150)
    const j1 = await viewStart(cdp)
    await touchEnd(cdp)
    const jPx = Math.abs(j1 - j0) * jPpms
    assert(checks, 'BW.j 甩动中再次按下 → 惯性立刻停（前后读数差 < 2px）', jPx < 2, `dxPx=${jPx.toFixed(2)}`)

    // BW.k：轻点歌词空白 → 选中被清空（回归保护，防止 click 守卫误吞轻点）
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    const kBlank = await ev(cdp, LYRIC_BLANK)
    if (kBlank === null) throw new Error('no blank point in [data-lyric-track]')
    await ev(cdp, '__lrc.store.getState().selectLine(__lrc.ids()[0])')
    await sleep(80)
    const kSel0 = await ev(cdp, '__lrc.sel()')
    await touchStart(cdp, [{ x: kBlank.x, y: kBlank.y, id: 1 }])
    await touchEnd(cdp)
    await sleep(150)
    const kSel1 = await ev(cdp, '__lrc.sel()')
    assert(
      checks,
      'BW.k 轻点歌词空白 → 选中被清空',
      kSel0.lineIds.length === 1 && kSel1.lineIds.length === 0,
      `sel=${kSel0.lineIds.join(',')} -> ${kSel1.lineIds.join(',') || '(empty)'}`,
    )

    // BW.f：桌面零变化 —— 鼠标横拖波形不动视口（先关掉触摸模拟，避免鼠标被转成触摸）
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await sleep(120)
    await setView(cdp, 0, 6000)
    const f0 = await viewStart(cdp)
    await mouse(cdp, 'mousePressed', tx, ty, { buttons: 1 })
    await sleep(30)
    await mouse(cdp, 'mouseMoved', tx - 30, ty, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseMoved', tx - 60, ty, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseReleased', tx - 60, ty, { buttons: 0 })
    await sleep(120)
    const f1 = await viewStart(cdp)
    assert(checks, 'BW.f 鼠标横拖波形不改 viewStartMs（桌面零变化）', Math.abs(f1 - f0) <= 1, `${f0} -> ${f1}`)

    // ---- BW.n / BW.o：未打轴块排序 + 拖块边缘自动滚（桌面鼠标，reset 后从干净 demo 起步）----
    await reset(cdp)
    // 只保留 2 行已打轴：删掉后两行 demo，得到「2 已打轴 + 2 未打轴」目标场景
    const nIds = await ev(cdp, '__lrc.ids()')
    await ev(cdp, `__lrc.store.getState().removeLines(${J(nIds.slice(2))})`)
    await sleep(100)
    const nTimedIds = await ev(cdp, '__lrc.ids()')
    const nTimes = []
    for (const id of nTimedIds) nTimes.push((await ev(cdp, `__lrc.times(${J(id)})`))[0])
    let nMax = -1
    let nMaxId = null
    nTimedIds.forEach((id, i) => {
      if (typeof nTimes[i] === 'number' && nTimes[i] > nMax) {
        nMax = nTimes[i]
        nMaxId = id
      }
    })
    const nBlankA = await ev(cdp, `__lrc.addBlank('BW排序A')`)
    const nBlankB = await ev(cdp, `__lrc.addBlank('BW排序B')`)
    await sleep(120)
    await setView(cdp, Math.max(0, nMax), 10000)
    await sleep(80)
    const nPpms = (await ev(cdp, '__lrc.viewInfo()')).pixelsPerMs
    const nDbm = await ev(cdp, '__lrc.defaultBlockMs()')
    const nLeft = async (id) => {
      const s = await ev(cdp, `(function(){var el=__lrc.block(${J(id)});return el?el.style.left:null})()`)
      return s === null ? null : Number.parseFloat(s)
    }
    const nLastLeft = await nLeft(nMaxId)
    const nALeft = await nLeft(nBlankA)
    const nBLeft = await nLeft(nBlankB)
    const nExpectA = nLastLeft === null ? null : nLastLeft + nDbm * nPpms
    assert(
      checks,
      'BW.n 未打轴块排在末尾：后两块 x 递增，且首块未打轴 = 最后已打轴块起点 + DEFAULT_BLOCK_MS',
      nLastLeft !== null &&
        nALeft !== null &&
        nBLeft !== null &&
        nBLeft > nALeft &&
        Math.abs(nALeft - nExpectA) <= 2,
      `last=${nLastLeft}, a=${nALeft}, b=${nBLeft}, expect=${nExpectA} (ppms=${nPpms}, dbm=${nDbm})`,
    )

    // BW.o：拖住块把指针停在视口右边缘 300ms → 视口自动右移、仍处拖动态、松开正常提交
    const oId = nTimedIds[0]
    const oT0 = (await ev(cdp, `__lrc.times(${J(oId)})`))[0]
    await setView(cdp, Math.max(0, oT0 - 1000), 8000)
    const oStart0 = await viewStart(cdp)
    const oLog0 = await ev(cdp, '__lrc.logLen()')
    const oP = await ev(cdp, `__lrc.point(${J(oId)})`)
    if (oP === null) throw new Error('no rect for ' + oId)
    const oX = Math.round(oP.x)
    const oY = Math.round(oP.y)
    const oHit = await ev(cdp, `__lrc.elementAt(${oX}, ${oY})`)
    if (oHit !== oId) throw new Error(`edge-pan drag miss: at (${oX},${oY}) hit=${oHit}`)
    const oTrack = await ev(
      cdp,
      `(function(){var el=document.querySelector('[data-lyric-track]');if(!el)return null;var r=el.getBoundingClientRect();return {left:r.left,right:r.right}})()`,
    )
    if (oTrack === null) throw new Error('no [data-lyric-track]')
    const oEdgeX = Math.round(oTrack.right - 2)
    await mouse(cdp, 'mousePressed', oX, oY, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', oX + 12, oY, { buttons: 1, button: 'left' })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', oEdgeX, oY, { buttons: 1, button: 'left' })
    await sleep(300)
    const oStart1 = await viewStart(cdp)
    const oStyle = await ev(cdp, `__lrc.style(${J(oId)})`)
    const oDragging = oStyle !== null && typeof oStyle.transform === 'string' && oStyle.transform !== ''
    await mouse(cdp, 'mouseReleased', oEdgeX, oY, { buttons: 0 })
    await sleep(180)
    const oLog1 = await ev(cdp, '__lrc.logLen()')
    const oT1 = (await ev(cdp, `__lrc.times(${J(oId)})`))[0]
    assert(
      checks,
      'BW.o 拖块贴视口右边缘 300ms → 视口自动右移、仍处拖动态、松开正常提交',
      oStart1 > oStart0 + 0.5 && oDragging && oLog1 > oLog0 && oT1 > oT0,
      `startMs ${Math.round(oStart0)} -> ${Math.round(oStart1)}, dragging=${oDragging}, log ${oLog0} -> ${oLog1}, t ${oT0} -> ${oT1}`,
    )

    // BW.p：单块拖到远超 0 的左侧 → 提交后 times[0] === 0，块左缘停在时间 0 的 x
    await reset(cdp)
    const pIds = await ev(cdp, '__lrc.ids()')
    const pId = pIds[0]
    const pT0 = (await ev(cdp, `__lrc.times(${J(pId)})`))[0]
    await setView(cdp, 0, 16000)
    await sleep(80)
    const pP = await ev(cdp, `__lrc.point(${J(pId)})`)
    if (pP === null) throw new Error('no rect for ' + pId)
    const pX = Math.round(pP.x)
    const pY = Math.round(pP.y)
    const pHit = await ev(cdp, `__lrc.elementAt(${pX}, ${pY})`)
    if (pHit !== pId) throw new Error(`zero-drag miss: at (${pX},${pY}) hit=${pHit}`)
    const pTrack = await ev(
      cdp,
      `(function(){var el=document.querySelector('[data-lyric-track]');if(!el)return null;var r=el.getBoundingClientRect();return {left:r.left,right:r.right}})()`,
    )
    if (pTrack === null) throw new Error('no [data-lyric-track]')
    const pLeftX = Math.round(pTrack.left + 2)
    const pLog0 = await ev(cdp, '__lrc.logLen()')
    await mouse(cdp, 'mousePressed', pX, pY, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', pX + 12, pY, { buttons: 1, button: 'left' })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', pLeftX, pY, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseReleased', pLeftX, pY, { buttons: 0 })
    await sleep(180)
    const pT1 = (await ev(cdp, `__lrc.times(${J(pId)})`))[0]
    const pLog1 = await ev(cdp, '__lrc.logLen()')
    const pRect = await ev(cdp, `__lrc.rect(${J(pId)})`)
    assert(
      checks,
      'BW.p 单块向左拖过 0 → 时间夹到 0、块左缘停在时间 0 的 x',
      pT1 === 0 && pRect !== null && pRect.left >= pTrack.left - 2 && pLog1 > pLog0,
      `t ${pT0} -> ${pT1}, rect.left ${pRect && pRect.left} vs track.left ${pTrack.left}, log ${pLog0} -> ${pLog1}`,
    )

    // BW.q：两块一起往左拖越界 → 最早块 = 0，间隔不变
    await reset(cdp)
    const qSettings0 = await ev(cdp, '__lrc.settings()')
    await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')
    const qIds = await ev(cdp, '__lrc.ids()')
    const qA = qIds[0]
    const qB = qIds[1]
    const qTA = (await ev(cdp, `__lrc.times(${J(qA)})`))[0]
    const qTB = (await ev(cdp, `__lrc.times(${J(qB)})`))[0]
    const qGap0 = qTB - qTA
    await ev(cdp, '__lrc.clearSel()')
    await ev(cdp, `__lrc.clickLineCheckbox(${J(qA)})`)
    await ev(cdp, `__lrc.clickLineCheckbox(${J(qB)})`)
    await setView(cdp, 0, 16000)
    await sleep(80)
    const qP = await ev(cdp, `__lrc.point(${J(qA)})`)
    if (qP === null) throw new Error('no rect for ' + qA)
    const qX = Math.round(qP.x)
    const qY = Math.round(qP.y)
    const qHit = await ev(cdp, `__lrc.elementAt(${qX}, ${qY})`)
    if (qHit !== qA) throw new Error(`multi zero-drag miss: at (${qX},${qY}) hit=${qHit}`)
    const qTrack = await ev(
      cdp,
      `(function(){var el=document.querySelector('[data-lyric-track]');if(!el)return null;var r=el.getBoundingClientRect();return {left:r.left,right:r.right}})()`,
    )
    if (qTrack === null) throw new Error('no [data-lyric-track]')
    const qLeftX = Math.round(qTrack.left + 2)
    const qLog0 = await ev(cdp, '__lrc.logLen()')
    await mouse(cdp, 'mousePressed', qX, qY, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', qX + 12, qY, { buttons: 1, button: 'left' })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', qLeftX, qY, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseReleased', qLeftX, qY, { buttons: 0 })
    await sleep(180)
    const qTA1 = (await ev(cdp, `__lrc.times(${J(qA)})`))[0]
    const qTB1 = (await ev(cdp, `__lrc.times(${J(qB)})`))[0]
    const qLog1 = await ev(cdp, '__lrc.logLen()')
    await ev(
      cdp,
      `__lrc.updateSettings({ confirmMajorChange: ${qSettings0.confirmMajorChange} })`,
    )
    assert(
      checks,
      'BW.q 两块一起左拖越界 → 最早块 = 0、两块间隔不变',
      qTA1 === 0 && qTB1 - qTA1 === qGap0 && qLog1 > qLog0,
      `tA ${qTA} -> ${qTA1}, tB ${qTB} -> ${qTB1}, gap ${qGap0}, log ${qLog0} -> ${qLog1}`,
    )

    // BW.r：字卡往左拖越界 → 该字时间 = 0，行级时间不动
    await reset(cdp)
    const rId = (await ev(cdp, '__lrc.ids()'))[0]
    const rWords0 = await ev(cdp, `__lrc.wordTimes(${J(rId)})`)
    const rWordIdx = rWords0.findIndex((t) => t !== null && t > 1000)
    if (rWordIdx < 0) throw new Error('BW.r 需要 demo 首行带字级')
    // 字卡只在 ≥0.3px/ms 展开：把行级挪到 0、该字挪到 300，一屏位移才够拖过 0 点
    await openLineSheet(cdp, 0)
    await ev(cdp, `__lrc.setLineTimeInput('0')`)
    await sleep(30)
    await ev(cdp, `__lrc.clickDialogSave()`)
    await sleep(100)
    if (await ev(cdp, '__lrc.confirmOpen()')) {
      await ev(cdp, '__lrc.clickConfirmOk()')
      await sleep(100)
    }
    await ev(cdp, `__lrc.absWord(${J(rId)}, ${rWordIdx}, 300)`)
    await sleep(80)
    await setView(cdp, 0, 1200)
    await sleep(120)
    const rLineT0 = (await ev(cdp, `__lrc.times(${J(rId)})`))[0]
    const rWordT0 = (await ev(cdp, `__lrc.wordTimes(${J(rId)})`))[rWordIdx]
    const rChip = await ev(cdp, `__lrc.chipRect(${J(rId)}, ${rWordIdx})`)
    if (rChip === null) throw new Error('no word chip rect')
    const rTrack = await ev(
      cdp,
      `(function(){var el=document.querySelector('[data-lyric-track]');if(!el)return null;var r=el.getBoundingClientRect();return {left:r.left,right:r.right}})()`,
    )
    if (rTrack === null) throw new Error('no [data-lyric-track]')
    const rLeftX = Math.round(rTrack.left + 2)
    const rX = Math.round(rChip.x)
    const rY = Math.round(rChip.y)
    await mouse(cdp, 'mousePressed', rX, rY, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', rX - 12, rY, { buttons: 1, button: 'left' })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', rLeftX, rY, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseReleased', rLeftX, rY, { buttons: 0 })
    await sleep(180)
    const rWords1 = await ev(cdp, `__lrc.wordTimes(${J(rId)})`)
    const rLineT1 = (await ev(cdp, `__lrc.times(${J(rId)})`))[0]
    assert(
      checks,
      'BW.r 字卡左拖越界 → 该字时间 = 0、行级时间不动',
      rWords1[rWordIdx] === 0 && rLineT1 === rLineT0,
      `word ${rWordT0} -> ${rWords1[rWordIdx]}, line ${rLineT0} -> ${rLineT1}, chip.x ${rX}`,
    )
  } finally {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(100)
    await reset(cdp)
  }
}
