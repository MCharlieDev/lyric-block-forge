// 工程文件（.lrcproj）序列化与反序列化：单文件 JSON，音频可选内嵌 base64。
import type { LyricDocument, OperationLog } from '@core'
import type { SessionAudioMeta } from './sessionStore'
import type { AppSettings } from '../stores/settingsStore'

/** 工程文件身份标识，用于拒绝其他 JSON。 */
export const PROJECT_KIND = 'lrc-editor-project'

/** 当前写出的工程文件版本；读到更高版本时明确拒绝。 */
export const PROJECT_FILE_VERSION = 1

/** 工程文件里的音频：元信息 + base64 字节。 */
export interface ProjectAudioPayload {
  meta: SessionAudioMeta
  base64: string
}

/** 解包后的工程内容，字段与 IndexedDB 里存的记录一一对应。 */
export interface ProjectFileData {
  document: LyricDocument
  log: OperationLog
  settings: AppSettings
  audio: ProjectAudioPayload | null
}

/** 解析结果：失败时只给可展示的文案，不抛异常。 */
export type ProjectFileParseResult =
  | { ok: true; data: ProjectFileData }
  | { ok: false; error: string }

/** 拼出单行 JSON（不缩进，避免 base64 被撑大）。 */
export async function buildProjectJson(input: {
  document: LyricDocument
  log: OperationLog
  settings: AppSettings
  audio: ProjectAudioPayload | null
}): Promise<string> {
  const audio =
    input.audio === null
      ? null
      : {
          name: input.audio.meta.name,
          mimeType: input.audio.meta.mimeType,
          durationMs: input.audio.meta.durationMs,
          sizeBytes: input.audio.meta.sizeBytes,
          fingerprint: input.audio.meta.fingerprint,
          dataBase64: input.audio.base64,
        }
  return JSON.stringify({
    kind: PROJECT_KIND,
    formatVersion: PROJECT_FILE_VERSION,
    savedAt: new Date().toISOString(),
    document: input.document,
    log: input.log,
    settings: input.settings,
    audio,
  })
}

/** 校验并拆开工程文件；校验顺序与文案固定。 */
export function parseProjectFile(text: string): ProjectFileParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: '不是有效的工程文件' }
  }
  if (raw === null || typeof raw !== 'object') {
    return { ok: false, error: '不是有效的工程文件' }
  }
  const record = raw as Record<string, unknown>
  if (record.kind !== PROJECT_KIND) {
    return { ok: false, error: '不是本编辑器的工程文件' }
  }
  const version = typeof record.formatVersion === 'number' ? record.formatVersion : NaN
  if (!Number.isFinite(version) || version < 1) {
    return { ok: false, error: '工程文件内容不完整' }
  }
  if (version > PROJECT_FILE_VERSION) {
    return {
      ok: false,
      error: `工程文件来自更新版本（v${version}），请升级后再打开`,
    }
  }
  const document = record.document as LyricDocument | null
  if (
    document === null ||
    typeof document !== 'object' ||
    !Array.isArray((document as { lines?: unknown }).lines)
  ) {
    return { ok: false, error: '工程文件内容不完整' }
  }
  const log = record.log as OperationLog | null
  if (log === null || typeof log !== 'object' || !Array.isArray(log.entries)) {
    return { ok: false, error: '工程文件内容不完整' }
  }
  const settings = record.settings
  if (settings === null || typeof settings !== 'object') {
    return { ok: false, error: '工程文件内容不完整' }
  }

  let audio: ProjectAudioPayload | null = null
  const rawAudio = record.audio
  if (rawAudio !== null && typeof rawAudio === 'object') {
    const item = rawAudio as Record<string, unknown>
    if (typeof item.dataBase64 !== 'string' || item.dataBase64 === '') {
      return { ok: false, error: '工程文件内容不完整' }
    }
    audio = {
      meta: {
        id: '',
        name: typeof item.name === 'string' ? item.name : 'audio',
        mimeType: typeof item.mimeType === 'string' ? item.mimeType : null,
        durationMs: typeof item.durationMs === 'number' ? item.durationMs : 0,
        sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : 0,
        fingerprint: typeof item.fingerprint === 'string' ? item.fingerprint : null,
      },
      base64: item.dataBase64,
    }
  }

  return {
    ok: true,
    data: {
      document,
      log,
      settings: settings as AppSettings,
      audio,
    },
  }
}

/** 触发浏览器下载；5s 后回收 object URL。 */
export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Blob → base64（取 data URL 逗号后的部分，不手写分块循环）。 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('读取音频失败'))
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string') {
        reject(new Error('读取音频失败'))
        return
      }
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.readAsDataURL(blob)
  })
}

/** base64 → Blob。 */
export function base64ToBlob(base64: string, mimeType: string | null): Blob {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new Blob([bytes], { type: mimeType ?? '' })
}
