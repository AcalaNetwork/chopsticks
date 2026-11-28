import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Block } from './blockchain/block.js'
import { HeadState } from './blockchain/head-state.js'
import type { Blockchain } from './blockchain/index.js'
import { ChopsticksProvider } from './chopsticks-provider.js'

function block(number: string) {
  const field = { toHex: () => number }
  return {
    header: Promise.resolve({
      number: field,
      parentHash: field,
      stateRoot: field,
      extrinsicsRoot: field,
      digest: { logs: [] },
    }),
    storageDiff: async () => ({}),
  } as unknown as Block
}

describe('local head subscriptions', () => {
  afterEach(() => vi.useRealTimers())

  it.each([
    ['chain_newHead', 'chain_subscribeNewHeads', 'chain_unsubscribeNewHeads'],
    ['chain_finalizedHead', 'chain_subscribeFinalizedHeads', 'chain_unsubscribeFinalizedHeads'],
  ])('delivers %s and releases its listener on unsubscribe', async (event, subscribe, unsubscribe) => {
    vi.useFakeTimers()
    const head = block('0x01')
    const headState = new HeadState(head)
    const remove = vi.spyOn(headState, 'unsubscribeHead')
    const provider = new ChopsticksProvider({ head, headState } as Blockchain)
    const callback = vi.fn()

    const id = await provider.subscribe(event, subscribe, [], callback)
    await vi.advanceTimersByTimeAsync(50)
    expect(callback).toHaveBeenLastCalledWith(null, expect.objectContaining({ number: '0x01' }))

    await headState.setHead(block('0x02'))
    expect(callback).toHaveBeenLastCalledWith(null, expect.objectContaining({ number: '0x02' }))
    expect(await provider.unsubscribe(event, unsubscribe, id)).toBe(true)
    expect(remove).toHaveBeenCalledWith(id)
    expect(await provider.unsubscribe(event, unsubscribe, id)).toBe(false)

    await headState.setHead(block('0x03'))
    expect(callback).toHaveBeenCalledTimes(2)
  })
})
