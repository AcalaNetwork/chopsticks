import type { HexString } from '@polkadot/util/types'

export default class KeyCache {
  readonly #successors = new Map<HexString, HexString>()

  constructor(readonly prefixLength: number) {}

  feed(keys: HexString[]) {
    for (let i = 1; i < keys.length; i++) {
      const cursor = keys[i - 1]
      const next = keys[i]
      if (cursor.length >= this.prefixLength && next.startsWith(cursor.slice(0, this.prefixLength)) && next > cursor) {
        this.#successors.set(cursor, next)
      }
    }
  }

  getPage(start: HexString, size: number): HexString[] {
    const keys: HexString[] = []
    let cursor = start
    while (keys.length < size) {
      const next = this.#successors.get(cursor)
      if (!next) break
      keys.push(next)
      cursor = next
    }
    return keys
  }

  async next(startKey: HexString): Promise<HexString | undefined> {
    return this.#successors.get(startKey)
  }
}
