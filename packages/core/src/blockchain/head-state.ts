import { defaultLogger } from '../logger.js'
import type { Block } from './block.js'

type Changes = [string, string | null][]
type Callback = (block: Block, changes: Changes) => void | Promise<void>

interface StorageListener {
  keys: string[]
  callback: Callback
  values?: (string | undefined)[]
  revision: number
}

export const randomId = () => Math.random().toString(36).substring(2)

const logger = defaultLogger.child({ name: 'head-state' })

export class HeadState {
  #headListeners: Record<string, (block: Block) => void | Promise<void>> = {}
  #storageListeners = new Map<string, StorageListener>()
  #revision = 0

  #head: Block

  constructor(head: Block) {
    this.#head = head
  }

  subscribeHead(cb: (block: Block) => void, id = randomId()) {
    this.#headListeners[id] = cb
    return id
  }

  unsubscribeHead(id: string) {
    delete this.#headListeners[id]
  }

  async subscribeStorage(keys: string[], callback: Callback, { id = randomId(), initial = false } = {}) {
    const listener: StorageListener = { keys, callback, revision: this.#revision }
    this.#storageListeners.set(id, listener)
    try {
      // A head change during setup invalidates the baseline. Read the replacement head before publishing it.
      for (;;) {
        const head = this.#head
        const revision = this.#revision
        const values = await head.getMany(keys)
        if (this.#storageListeners.get(id) !== listener) return id
        if (revision !== this.#revision) continue
        listener.revision = revision
        listener.values = values
        if (initial) {
          const changes: Changes = keys.map((key, i) => [key, values[i] ?? null])
          await callback(head, changes)
        }
        return id
      }
    } catch (error) {
      if (this.#storageListeners.get(id) === listener) this.unsubscribeStorage(id)
      throw error
    }
  }

  unsubscribeStorage(id: string) {
    this.#storageListeners.delete(id)
  }

  async setHead(head: Block) {
    this.#head = head
    const revision = ++this.#revision

    for (const cb of Object.values(this.#headListeners)) {
      try {
        await cb(head)
      } catch (error) {
        logger.error(error, 'setHead head callback error')
      }
    }

    const listeners = [...this.#storageListeners].filter(
      ([, listener]) => listener.values && listener.revision < revision,
    )
    const keys = [...new Set(listeners.flatMap(([, listener]) => listener.keys))]
    if (!keys.length) return

    const values = await head.getMany(keys)
    const byKey = new Map(keys.map((key, i) => [key, values[i]]))
    for (const [id, listener] of listeners) {
      const previous = listener.values
      if (!previous || this.#storageListeners.get(id) !== listener || listener.revision >= revision) continue
      const changes: Changes = []
      for (const [i, key] of listener.keys.entries()) {
        const value = byKey.get(key)
        if (value !== previous[i]) {
          changes.push([key, value ?? null])
          previous[i] = value
        }
      }
      listener.revision = revision
      if (changes.length) {
        try {
          await listener.callback(head, changes)
        } catch (error) {
          logger.error(error, 'setHead storage diff callback error')
        }
      }
    }
  }
}
