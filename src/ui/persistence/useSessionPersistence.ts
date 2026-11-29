import { useCallback, useEffect, useRef, useState } from 'react'
import type { AudioAsset } from '@core'
import { useAdapters } from '../context/AdapterContext'
import { useEditorStore } from '../stores/editorStore'
import { useSettingsStore } from '../stores/settingsStore'
import {
  clearSession,
  loadAudioBlob,
  loadSession,
  saveAudioBlob,
  saveSession,
  shouldStoreAudio,
  takeStagedAudioBlob,
  type SessionRecord,
} from './sessionStore'

/** 变更后等这么久再落盘，避免连续拖动 / 输入把 IndexedDB 写爆。 */
const SAVE_DEBOUNCE_MS = 800

/** 启动询问弹窗需要的会话摘要。 */
export interface PendingRestore {
  savedAt: number
  lineCount: number
  logCount: number
}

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
            // 超限时只留元数据：下次启动靠这个标记跳过 blob 读取并给出提示
            storedAudio: shouldStoreAudio(asset.source.sizeBytes ?? 0),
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
  // 超限音频不落 blob：库记录照写，避免整条记录被一段大文件拖死
  if (!shouldStoreAudio(asset.source.sizeBytes ?? 0)) return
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
 * 任何一次误保存都会把用户的会话覆盖掉。有记录但未开启自动恢复时，`hydrated`
 * 会一直保持 `false` 直到用户点「恢复 / 重新开始」。
 */
export function useSessionPersistence(): {
  hydrated: boolean
  pendingRestore: PendingRestore | null
  restoreSession: () => Promise<void>
  discardSession: () => Promise<void>
  /** 恢复回来的音频超限未落库：界面据此提示重新选择音频。 */
  audioOversizeHint: boolean
} {
  const adapters = useAdapters()
  const [hydrated, setHydrated] = useState(false)
  const hydratedRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null)
  // 启动读到、但等用户作答的那条库记录
  const recordRef = useRef<SessionRecord | null>(null)
  // 「重新开始」清库后到首次真实变更之间不许回写，否则刷新又把空文档写回去
  const savingEnabledRef = useRef(true)
  const [audioOversizeHint, setAudioOversizeHint] = useState(false)

  /** 把一条库记录整体装回 store（音频按需重建）。 */
  const applyRecord = useCallback(
    async (record: SessionRecord): Promise<void> => {
      let document = record.document
      let audioAsset: AudioAsset | null = null
      // 旧记录没有该字段：缺省按「已存」处理
      const audioStored = record.audio !== null && record.audio.storedAudio !== false
      setAudioOversizeHint(record.audio !== null && record.audio.storedAudio === false)
      if (record.audio !== null && audioStored) {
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

      useEditorStore.getState().hydrateFromSession({
        document,
        log: record.log,
        // 启动开关是当前偏好，不能被旧快照回滚——否则刚勾的「以后自动恢复」立即失效
        settings: {
          ...record.settings,
          sessionRestoreAuto: useSettingsStore.getState().settings.sessionRestoreAuto,
        },
        audioAsset,
      })
    },
    [adapters],
  )

  // 启动：设置回读完成后读库，按开关决定静默恢复还是挂起询问
  useEffect(() => {
    let cancelled = false
    void (async () => {
      // 是否静默恢复取决于 localStorage 里的开关，必须先等设置回读
      await waitForSettingsHydrated()
      if (cancelled) return

      const record = await loadSession()
      if (cancelled) return
      if (record === null) {
        hydratedRef.current = true
        setHydrated(true)
        return
      }

      if (useSettingsStore.getState().settings.sessionRestoreAuto) {
        await applyRecord(record)
        if (cancelled) return
        hydratedRef.current = true
        setHydrated(true)
        return
      }

      // 有记录但未开启自动恢复：不碰 store，等用户显式作答
      recordRef.current = record
      setPendingRestore({
        savedAt: record.savedAt,
        lineCount: record.document.lines.length,
        logCount: record.log.entries.length,
      })
    })()
    return () => {
      cancelled = true
    }
  }, [applyRecord])

  /** 用户点「恢复」：装回记录并交棒给自动保存。 */
  const restoreSession = useCallback(async (): Promise<void> => {
    const record = recordRef.current
    if (record === null) return
    recordRef.current = null
    await applyRecord(record)
    hydratedRef.current = true
    setPendingRestore(null)
    setHydrated(true)
  }, [applyRecord])

  /** 用户点「重新开始」：清掉库里的记录，留在初始文档，等首次编辑再写库。 */
  const discardSession = useCallback(async (): Promise<void> => {
    recordRef.current = null
    await clearSession()
    setAudioOversizeHint(false)
    savingEnabledRef.current = false
    hydratedRef.current = true
    setPendingRestore(null)
    setHydrated(true)
  }, [])

  // 变更订阅：文档版本 / 日志条数 / 设置 / 音频资产
  useEffect(() => {
    const scheduleSave = (): void => {
      if (!hydratedRef.current || !savingEnabledRef.current) return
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
        savingEnabledRef.current = true
        scheduleSave()
      }
      const audioId = state.audioAsset?.id ?? null
      if (audioId !== (prev.audioAsset?.id ?? null)) {
        if (!hydratedRef.current) return
        // 换了新的音频文件：超限提示不再成立
        if (audioId !== null) setAudioOversizeHint(false)
        savingEnabledRef.current = true
        void writeAudioBlob(state.audioAsset)
        scheduleSave()
      }
    })

    const unsubscribeSettings = useSettingsStore.subscribe((state, prev) => {
      if (state.settings !== prev.settings) {
        savingEnabledRef.current = true
        scheduleSave()
      }
    })

    const flush = (): void => {
      if (!hydratedRef.current || !savingEnabledRef.current) return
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

  return { hydrated, pendingRestore, restoreSession, discardSession, audioOversizeHint }
}
