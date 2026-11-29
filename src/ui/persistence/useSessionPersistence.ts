import { useEffect, useRef, useState } from 'react'
import type { AudioAsset } from '@core'
import { useAdapters } from '../context/AdapterContext'
import { useEditorStore } from '../stores/editorStore'
import { useSettingsStore } from '../stores/settingsStore'
import {
  loadAudioBlob,
  loadSession,
  saveAudioBlob,
  saveSession,
  takeStagedAudioBlob,
  type SessionRecord,
} from './sessionStore'

/** 变更后等这么久再落盘，避免连续拖动 / 输入把 IndexedDB 写爆。 */
const SAVE_DEBOUNCE_MS = 800

/** 把当前 store 的快照写进 `session/current`。 */
async function writeSessionFromStores(): Promise<void> {
  const editor = useEditorStore.getState()
  const settings = useSettingsStore.getState().settings
  const asset = editor.audioAsset
  const record: SessionRecord = {
    id: 'current',
    formatVersion: 1,
    savedAt: Date.now(),
    document: editor.document,
    log: editor.log,
    settings,
    audio:
      asset === null
        ? null
        : {
            id: asset.id,
            name: asset.source.name,
            mimeType: asset.source.mimeType,
            durationMs: asset.durationMs,
            sizeBytes: asset.source.sizeBytes ?? 0,
            fingerprint: asset.fingerprint,
          },
  }
  await saveSession(record)
}

/**
 * 把音频字节写进 `audio` store（每个资源只写一次）。
 *
 * 优先取导入命令暂存的 File；没有暂存才尝试 `fetch(uri)`（音频端口解码后会 revoke
 * object URL，暂存路径才是常态）。
 */
async function writeAudioBlob(asset: AudioAsset | null): Promise<void> {
  if (asset === null) return
  try {
    const id = asset.id
    if ((await loadAudioBlob(id)) !== null) return
    const staged = takeStagedAudioBlob(asset.source.uri)
    if (staged !== null) {
      await saveAudioBlob(id, staged)
      return
    }
    const response = await fetch(asset.source.uri)
    await saveAudioBlob(id, await response.blob())
  } catch (error) {
    console.warn('[session] 音频落库失败，已降级为不保存', error)
  }
}

/** 等设置 store 先完成本地存储回读，保证库里存的设置最后生效。 */
function waitForSettingsHydrated(): Promise<void> {
  if (useSettingsStore.getState().hydrated) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const unsubscribe = useSettingsStore.subscribe((state) => {
      if (state.hydrated) {
        unsubscribe()
        resolve()
      }
    })
    // 存储读回异常时也不阻塞启动
    window.setTimeout(() => {
      unsubscribe()
      resolve()
    }, 2000)
  })
}

/**
 * 会话持久化：启动恢复 + 变更自动保存。
 *
 * **`hydrated === false` 期间保存器完全沉默**——启动时 store 还是 demo 文档，
 * 任何一次误保存都会把用户的会话覆盖掉。
 */
export function useSessionPersistence(): { hydrated: boolean } {
  const adapters = useAdapters()
  const [hydrated, setHydrated] = useState(false)
  const hydratedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  // 启动恢复：一次性把 document / log / settings / audioAsset 灌回 store
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const record = await loadSession()
      if (cancelled) return
      if (record === null) {
        hydratedRef.current = true
        setHydrated(true)
        return
      }

      await waitForSettingsHydrated()
      if (cancelled) return

      let document = record.document
      let audioAsset: AudioAsset | null = null
      if (record.audio !== null) {
        const blob = await loadAudioBlob(record.audio.id)
        if (blob !== null) {
          const uri = URL.createObjectURL(blob)
          const draft: AudioAsset = {
            id: record.audio.id,
            source: {
              kind: 'object-url',
              uri,
              name: record.audio.name,
              mimeType: record.audio.mimeType,
              sizeBytes: record.audio.sizeBytes,
            },
            durationMs: record.audio.durationMs,
            sampleRate: 0,
            channelCount: 0,
            waveformCacheKey: null,
            fingerprint: record.audio.fingerprint,
            analysis: null,
          }
          try {
            await adapters.audio.load(draft)
            const spec = adapters.audio.getSpec()
            audioAsset = {
              ...draft,
              durationMs: draft.durationMs > 0 ? draft.durationMs : Math.round(spec?.durationMs ?? 0),
              sampleRate: spec?.sampleRate ?? 0,
              channelCount: spec?.channelCount ?? 0,
            }
            void adapters.audio.preparePeaks().catch((error: unknown) => {
              console.warn('[session] 重建波形失败', error)
            })
          } catch (error) {
            console.warn('[session] 恢复音频失败，按无音频处理', error)
            audioAsset = null
          }
        }
        // 音频引用与资产必须同生共死；blob 丢了就清掉文档里的悬空引用
        if (audioAsset === null) document = { ...document, audioRef: null }
      } else if (document.audioRef !== null) {
        document = { ...document, audioRef: null }
      }

      if (cancelled) return
      useEditorStore.getState().hydrateFromSession({
        document,
        log: record.log,
        settings: record.settings,
        audioAsset,
      })
      hydratedRef.current = true
      setHydrated(true)
    })()
    return () => {
      cancelled = true
    }
  }, [adapters])

  // 变更订阅：文档版本 / 日志条数 / 设置 / 音频资产
  useEffect(() => {
    const scheduleSave = (): void => {
      if (!hydratedRef.current) return
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        void writeSessionFromStores()
      }, SAVE_DEBOUNCE_MS)
    }

    const unsubscribeEditor = useEditorStore.subscribe((state, prev) => {
      if (
        state.document.version !== prev.document.version ||
        state.log.entries.length !== prev.log.entries.length
      ) {
        scheduleSave()
      }
      const audioId = state.audioAsset?.id ?? null
      if (audioId !== (prev.audioAsset?.id ?? null)) {
        if (!hydratedRef.current) return
        void writeAudioBlob(state.audioAsset)
        scheduleSave()
      }
    })

    const unsubscribeSettings = useSettingsStore.subscribe((state, prev) => {
      if (state.settings !== prev.settings) scheduleSave()
    })

    const flush = (): void => {
      if (!hydratedRef.current) return
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      void writeSessionFromStores()
    }

    const handleVisibility = (): void => {
      if (document.visibilityState === 'hidden') flush()
    }

    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', handleVisibility)
      unsubscribeEditor()
      unsubscribeSettings()
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  return { hydrated }
}
