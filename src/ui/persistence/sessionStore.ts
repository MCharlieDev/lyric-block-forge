import type { LyricDocument, OperationLog } from '@core'
import type { AppSettings } from '../stores/settingsStore'

/**
 * 「最近一次会话」的 IndexedDB 存取层。
 *
 * 两条硬性约定：
 * - 音频 blob 与文档分开两个 store：文档小、每次变更都写；blob 大、只在换音频时写一次。
 * - `audioAsset.source.uri` 是 object URL，不进库；恢复时用 `URL.createObjectURL(blob)` 重建。
 *
 * 所有对外函数都是「尽力而为」：失败只 `console.warn`，绝不把异常抛给 UI。
 */

const DB_NAME = 'lrc-editor'
const DB_VERSION = 1
const SESSION_STORE = 'session'
const AUDIO_STORE = 'audio'
const SESSION_ID = 'current'

/** 当前写出的会话格式版本；只写不校（读到时版本不认识按「无会话」处理） */
const FORMAT_VERSION = 1

/** 单条音频落库上限：超过 40 MB 只存元数据，避免一段大文件吃光配额。 */
export const AUDIO_STORE_MAX_BYTES = 40 * 1024 * 1024

/** 该大小的音频是否写进库；等于上限仍写入（边界可断言）。 */
export function shouldStoreAudio(sizeBytes: number): boolean {
  return sizeBytes <= AUDIO_STORE_MAX_BYTES
}

/** 库里保存的音频元数据（不含 blob 本身）。 */
export interface SessionAudioMeta {
  id: string
  name: string
  mimeType: string | null
  durationMs: number
  sizeBytes: number
  fingerprint: string | null
  /** 本次是否真的把 blob 写进了库；缺省视为 `true`（兼容旧记录）。 */
  storedAudio?: boolean
}

/** `session` store 的固定主键记录。 */
export interface SessionRecord {
  id: typeof SESSION_ID
  formatVersion: number
  savedAt: number
  document: LyricDocument
  log: OperationLog
  settings: AppSettings
  audio: SessionAudioMeta | null
}

let dbPromise: Promise<IDBDatabase> | null = null
/** 库已被外部删除（versionchange → newVersion === null）：本页不再回写，避免把删掉的库又建回来 */
let dbDeleted = false

/**
 * 打开数据库（单例缓存）。
 *
 * `onversionchange` 里主动关闭连接：harness 的 `deleteDatabase` 才不会卡在 blocked；
 * 删除请求（`newVersion === null`）同时打上标记，后续保存直接跳过。
 */
export function openDb(): Promise<IDBDatabase> {
  if (dbPromise !== null) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(SESSION_STORE)) {
          db.createObjectStore(SESSION_STORE, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
          db.createObjectStore(AUDIO_STORE, { keyPath: 'id' })
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = (event) => {
          if (event.newVersion === null) dbDeleted = true
          db.close()
          dbPromise = null
        }
        resolve(db)
      }
      request.onerror = () => reject(request.error ?? new Error('打开 IndexedDB 失败'))
      request.onblocked = () => reject(new Error('IndexedDB 被其他连接占用'))
    } catch (error) {
      reject(error)
    }
  }).catch((error: unknown) => {
    dbPromise = null
    throw error
  })
  return dbPromise
}

/** 在指定 store 上跑一次事务，等事务完成（而非单个 request）。 */
function runTransaction(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 事务失败'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务中止'))
    work(tx.objectStore(storeName))
  })
}

/** 读单个主键的值。 */
function readValue<T>(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const request = tx.objectStore(storeName).get(key)
    request.onsuccess = () => resolve(request.result as T | undefined)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 读取失败'))
  })
}

/** 写 `session/current`。 */
export async function saveSession(record: SessionRecord): Promise<void> {
  if (dbDeleted) return
  try {
    const db = await openDb()
    await runTransaction(db, SESSION_STORE, 'readwrite', (store) => {
      store.put(record)
    })
  } catch (error) {
    console.warn('[session] 保存会话失败，已降级为不保存', error)
  }
}

/** 读 `session/current`；无记录 / 异常 / 版本不认识一律返回 `null`。 */
export async function loadSession(): Promise<SessionRecord | null> {
  if (dbDeleted) return null
  try {
    const db = await openDb()
    const record = await readValue<SessionRecord>(db, SESSION_STORE, SESSION_ID)
    if (record === undefined || record === null) return null
    if (record.formatVersion !== FORMAT_VERSION) return null
    return record
  } catch (error) {
    console.warn('[session] 读取会话失败，按无会话处理', error)
    return null
  }
}

/** 写音频 blob（每个资源只写一次）。 */
export async function saveAudioBlob(id: string, blob: Blob): Promise<void> {
  if (dbDeleted) return
  try {
    const db = await openDb()
    await runTransaction(db, AUDIO_STORE, 'readwrite', (store) => {
      store.put({ id, blob })
    })
  } catch (error) {
    console.warn('[session] 保存音频失败，已降级为不保存', error)
  }
}

/** 读音频 blob；无记录 / 异常返回 `null`。 */
export async function loadAudioBlob(id: string): Promise<Blob | null> {
  if (dbDeleted) return null
  try {
    const db = await openDb()
    const entry = await readValue<{ id: string; blob: Blob }>(db, AUDIO_STORE, id)
    return entry?.blob ?? null
  } catch (error) {
    console.warn('[session] 读取音频失败', error)
    return null
  }
}

/** 清空两个 store（harness 与将来「重置」用）。 */
export async function clearSession(): Promise<void> {
  if (dbDeleted) return
  try {
    const db = await openDb()
    await runTransaction(db, SESSION_STORE, 'readwrite', (store) => {
      store.clear()
    })
    await runTransaction(db, AUDIO_STORE, 'readwrite', (store) => {
      store.clear()
    })
  } catch (error) {
    console.warn('[session] 清空会话失败', error)
  }
}

/**
 * 暂存「刚导入、尚未落库」的音频字节。
 *
 * 音频端口解码后会在 `finally` 里 revoke object URL，之后再 `fetch(uri)` 必然失败；
 * 导入命令在调用 `audio.load` 前把 File 暂存到这里，保存器按 uri 取回。
 */
const stagedAudioBlobs = new Map<string, Blob>()

/** 暂存一次导入的音频字节（只保留最近一次）。 */
export function stageImportedAudioBlob(uri: string, blob: Blob): void {
  stagedAudioBlobs.clear()
  stagedAudioBlobs.set(uri, blob)
}

/** 按 uri 取走暂存字节（取走即删）。 */
export function takeStagedAudioBlob(uri: string): Blob | null {
  const blob = stagedAudioBlobs.get(uri)
  if (blob === undefined) return null
  stagedAudioBlobs.delete(uri)
  return blob
}
