// 工程文件（.lrcproj）的导出 / 导入编排：读写 IndexedDB、重建音频、整体替换当前工程。
import type { AdapterContext } from '@adapters'
import type { AudioAsset } from '@core'
import { useEditorStore } from '../stores/editorStore'
import { useSettingsStore } from '../stores/settingsStore'
import { showToast } from '../stores/toastStore'
import {
  base64ToBlob,
  blobToBase64,
  buildProjectJson,
  downloadBlob,
  parseProjectFile,
  type ProjectAudioPayload,
} from './projectFile'
import {
  loadAudioBlob,
  saveAudioBlob,
  saveSession,
  takeStagedAudioBlob,
  type SessionAudioMeta,
  type SessionRecord,
} from './sessionStore'

/** 文件名里不允许出现的字符。 */
const ILLEGAL_NAME_CHARS = /[\\/:*?"<>|]/g

/** 导入结果：失败只给文案，当前工程保持原样。 */
export type ImportProjectResult = { ok: true } | { ok: false; message: string }

/** 从音频资产拿字节：暂存 File → 会话库已有 → 运行时 object URL。 */
async function readAudioBlob(asset: AudioAsset): Promise<Blob> {
  const staged = takeStagedAudioBlob(asset.source.uri)
  if (staged !== null) return staged
  const stored = await loadAudioBlob(asset.id)
  if (stored !== null) return stored
  const response = await fetch(asset.source.uri)
  return response.blob()
}

/** 导出文件名：优先文档标题，否则按时间戳。 */
function projectFileName(title: string | undefined): string {
  const cleaned = (title ?? '').trim().replace(ILLEGAL_NAME_CHARS, '-')
  if (cleaned !== '') return `${cleaned}.lrcproj`
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}`
  return `lrc-project-${stamp}.lrcproj`
}

/** 音频资产 → 会话库里的元信息。 */
function audioMetaOf(asset: AudioAsset): SessionAudioMeta {
  return {
    id: asset.id,
    name: asset.source.name,
    mimeType: asset.source.mimeType,
    durationMs: asset.durationMs,
    sizeBytes: asset.source.sizeBytes ?? 0,
    fingerprint: asset.fingerprint,
  }
}

/**
 * 导出当前工程为 `.lrcproj`。
 *
 * 音频读取失败时降级为「不含音频继续导出」，并以 toast 告知，不阻断导出。
 */
export async function exportProjectFile({ includeAudio }: { includeAudio: boolean }): Promise<void> {
  const editor = useEditorStore.getState()
  const settings = useSettingsStore.getState().settings
  let audio: ProjectAudioPayload | null = null

  if (includeAudio && editor.audioAsset !== null) {
    const asset = editor.audioAsset
    try {
      const blob = await readAudioBlob(asset)
      audio = { meta: audioMetaOf(asset), base64: await blobToBase64(blob) }
    } catch (error) {
      console.warn('[project] 音频读取失败，导出不含音频', error)
      showToast('音频读取失败，已导出不含音频的工程')
    }
  }

  const json = await buildProjectJson({
    document: editor.document,
    log: editor.log,
    settings,
    audio,
  })
  downloadBlob(projectFileName(editor.document.meta?.title), new Blob([json], { type: 'application/json' }))
}

/**
 * 导入工程文件并整体替换当前工程。
 *
 * 顺序固定：先校验文件 → 再解码音频 → 最后 hydrate；任一步失败都不改当前工程。
 */
export async function importProjectFile(
  file: File,
  adapters: AdapterContext,
): Promise<ImportProjectResult> {
  const text = await file.text()
  const parsed = parseProjectFile(text)
  if (!parsed.ok) return { ok: false, message: parsed.error }

  const { document, log, settings, audio } = parsed.data
  let audioAsset: AudioAsset | null = null
  let audioBlob: Blob | null = null

  if (audio !== null) {
    try {
      audioBlob = base64ToBlob(audio.base64, audio.meta.mimeType)
      // 沿用文档里的音频引用作为资产 id，避免导出 / 导入后引用悬空
      const id = document.audioRef ?? `audio-${Date.now()}`
      const draft: AudioAsset = {
        id,
        source: {
          kind: 'object-url',
          uri: URL.createObjectURL(audioBlob),
          name: audio.meta.name,
          mimeType: audio.meta.mimeType,
          sizeBytes: audio.meta.sizeBytes,
        },
        durationMs: audio.meta.durationMs,
        sampleRate: 0,
        channelCount: 0,
        waveformCacheKey: null,
        fingerprint: audio.meta.fingerprint,
        analysis: null,
      }
      await adapters.audio.load(draft)
      const spec = adapters.audio.getSpec()
      audioAsset = {
        ...draft,
        durationMs: spec?.durationMs !== undefined && spec.durationMs > 0
          ? Math.round(spec.durationMs)
          : audio.meta.durationMs,
        sampleRate: spec?.sampleRate ?? 0,
        channelCount: spec?.channelCount ?? 0,
      }
      void adapters.audio.preparePeaks().catch((error: unknown) => {
        console.warn('[project] 导入后重建波形失败', error)
      })
    } catch (error) {
      console.warn('[project] 音频解码失败，导入已取消', error)
      return { ok: false, message: '工程文件里的音频无法读取，导入已取消' }
    }
  } else {
    // 无条件卸载：导入不含音频的工程时，引擎里可能还残留上一首歌的缓冲
    void adapters.audio.unload()
  }

  const nextDocument = {
    ...document,
    audioRef: audioAsset === null ? null : audioAsset.id,
  }

  useEditorStore.getState().hydrateFromSession({
    document: nextDocument,
    log,
    settings,
    audioAsset,
  })
  const nextSettings = useSettingsStore.getState().settings

  // 立刻落盘：否则导入后 800ms 内刷新会掉回旧会话
  const record: SessionRecord = {
    id: 'current',
    formatVersion: 1,
    savedAt: Date.now(),
    document: nextDocument,
    log,
    settings: nextSettings,
    audio: audioAsset === null ? null : audioMetaOf(audioAsset),
  }
  await saveSession(record)
  if (audioAsset !== null && audioBlob !== null) {
    await saveAudioBlob(audioAsset.id, audioBlob)
  }
  return { ok: true }
}
