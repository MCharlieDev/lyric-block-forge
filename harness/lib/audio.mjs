// 音频基础设施：静音 WAV 生成、真实文件入口导入、时长/峰值就绪等待与假时钟播放控制。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ev, sleep } from './cdp.mjs'
import { mouse } from './app.mjs'

/* ------------- AL~AW：视口跟随 / 屏外箭头 验收基础设施 ------------- */

/** 静音 WAV 路径：8kHz / 16bit / mono / 60s，data 全零 = 静音。 */
export const WAV_PATH = path.join(os.tmpdir(), 'lrc-cdp', 'silence-60s.wav')

/** 生成静音 WAV（幂等）：真实 decode 得真 buffer，走真实文件入口导入。 */
export function ensureSilenceWav() {
  fs.mkdirSync(path.dirname(WAV_PATH), { recursive: true })
  if (fs.existsSync(WAV_PATH) && fs.statSync(WAV_PATH).size > 44) return WAV_PATH
  const sampleRate = 8000
  const channels = 1
  const bits = 16
  const dataSize = sampleRate * 60 * channels * (bits / 8)
  const buf = Buffer.alloc(44 + dataSize) // 全零即静音
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8, 'ascii')
  buf.write('fmt ', 12, 'ascii')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(channels, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * channels * (bits / 8), 28) // byteRate
  buf.writeUInt16LE(channels * (bits / 8), 32) // blockAlign
  buf.writeUInt16LE(bits, 34)
  buf.write('data', 36, 'ascii')
  buf.writeUInt32LE(dataSize, 40)
  fs.writeFileSync(WAV_PATH, buf)
  return WAV_PATH
}

/**
 * 点顶栏「导入」图标 → 二级菜单「导入音频文件」→ 拦截文件选择框 →
 * 塞入静音 WAV（真实 decode 路径）。
 *
 * 顶栏已统一为纯图标 + 二级下拉，所以必须两次点击：先开菜单、再点条目。
 */
export async function importAudio(cdp) {
  ensureSilenceWav()
  const rect = await ev(cdp, '__lrc.importAudioButtonRect()')
  if (!rect) throw new Error('import audio button not found')
  const x = Math.round(rect.x)
  const y = Math.round(rect.y)
  await mouse(cdp, 'mousePressed', x, y, { buttons: 1 })
  await mouse(cdp, 'mouseReleased', x, y, { buttons: 0 })
  await sleep(100)

  const itemRect = await ev(cdp, '__lrc.importAudioMenuRect()')
  if (!itemRect) throw new Error('import audio menu item not found')
  const ix = Math.round(itemRect.x)
  const iy = Math.round(itemRect.y)
  const chooser = cdp.waitEvent('Page.fileChooserOpened', 12000).catch(() => null)
  await mouse(cdp, 'mousePressed', ix, iy, { buttons: 1 })
  await mouse(cdp, 'mouseReleased', ix, iy, { buttons: 0 })
  const params = await chooser
  if (params && params.backendNodeId) {
    await cdp.send('DOM.setFileInputFiles', { files: [WAV_PATH], backendNodeId: params.backendNodeId })
    return 'chooser'
  }
  // 兜底：直接找页面上的隐藏 input[type=file]
  const doc = await cdp.send('DOM.getDocument', { depth: -1 })
  const q = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
  if (!q || !q.nodeId) throw new Error('no file input for fallback')
  await cdp.send('DOM.setFileInputFiles', { files: [WAV_PATH], nodeId: q.nodeId })
  return 'fallback'
}

/** 等音频时长就绪 + 峰值金字塔 ready。返回时长（ms）。 */
export async function waitAudioReady(cdp, timeoutMs = 12000) {
  const t0 = Date.now()
  let dur = 0
  while (Date.now() - t0 < timeoutMs) {
    dur = await ev(cdp, '__lrc.audioDurationMs()')
    if (typeof dur === 'number' && dur > 0) break
    await sleep(100)
  }
  if (!(dur > 0)) throw new Error('audio duration not ready')
  const t1 = Date.now()
  while (Date.now() - t1 < timeoutMs) {
    const st = await ev(cdp, '__lrc.peakState()')
    if (st === 'ready') return dur
    if (st === 'error') throw new Error('peak build error')
    await sleep(100)
  }
  throw new Error('peak build timeout')
}

/** 导入静音 WAV 并等到时长 / 峰值都就绪。 */
export async function setupAudio(cdp) {
  await importAudio(cdp)
  return waitAudioReady(cdp)
}

/** 把假时钟对准 atMs 并开始播放（真实 16ms tick）。 */
export async function armPlayback(cdp, atMs) {
  await ev(cdp, `__lrc.setClockMs(${atMs})`)
  await ev(cdp, '__lrc.pauseAudio()')
  await ev(cdp, `__lrc.seekAudio(${atMs})`)
  await ev(cdp, '__lrc.playAudio()')
  for (let i = 0; i < 40; i++) {
    if (await ev(cdp, '__lrc.isPlaying()')) return true
    await sleep(25)
  }
  return false
}

/** 推进假时钟并等真实 tick 把视口 / 箭头刷到新状态。 */
export async function advanceTo(cdp, targetMs, settleMs = 320) {
  await ev(cdp, `__lrc.setClockMs(${targetMs})`)
  await sleep(settleMs)
}
