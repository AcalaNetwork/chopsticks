import { afterEach, describe, expect, it, vi } from 'vitest'
import { Api } from './api.js'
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
    const chain = { head, headState }
    const provider = new ChopsticksProvider(chain as Blockchain)
    const callback = vi.fn()

    const id = await provider.subscribe(event, subscribe, [], callback)
    expect(callback).not.toHaveBeenCalled()
    chain.head = block('0x02')
    await headState.setHead(chain.head)
    await vi.runAllTimersAsync()
    expect(callback.mock.calls.map(([, header]) => header.number)).toEqual(['0x01', '0x02'])
    expect(await provider.unsubscribe(event, unsubscribe, id)).toBe(true)
    expect(remove).toHaveBeenCalledWith(id)
    expect(await provider.unsubscribe(event, unsubscribe, id)).toBe(false)

    await headState.setHead(block('0x03'))
    await vi.runAllTimersAsync()
    expect(callback).toHaveBeenCalledTimes(2)
  })
})

describe('local storage subscriptions', () => {
  afterEach(() => vi.useRealTimers())

  function storageBlock(hash: string, storage: Record<string, string>) {
    const getMany = vi.fn(async (keys: string[]) => keys.map((key) => storage[key]))
    return { head: { hash, getMany } as unknown as Block, getMany }
  }

  it('reads one initial snapshot, reports rollbacks and stops reading after unsubscribe', async () => {
    vi.useFakeTimers()
    const first = storageBlock('0x01', { '0xaa': '0x11' })
    const second = storageBlock('0x02', { '0xaa': '0x11', '0xbb': '0x22' })
    const headState = new HeadState(first.head)
    const provider = new ChopsticksProvider({ head: first.head, headState } as Blockchain)
    const changes = vi.fn()
    const keys = ['0xbb', '0xaa']

    const id = await provider.subscribe('state_storage', 'state_subscribeStorage', [keys], changes)
    expect(changes).not.toHaveBeenCalled()
    expect(first.getMany.mock.calls).toEqual([[keys]])

    await headState.setHead(second.head)
    await headState.setHead(first.head)
    await vi.runAllTimersAsync()
    expect(changes.mock.calls.map(([, data]) => data)).toEqual([
      {
        block: '0x01',
        changes: [
          ['0xbb', null],
          ['0xaa', '0x11'],
        ],
      },
      { block: '0x02', changes: [['0xbb', '0x22']] },
      { block: '0x01', changes: [['0xbb', null]] },
    ])

    expect(await provider.unsubscribe('state_storage', 'state_unsubscribeStorage', id)).toBe(true)
    await headState.setHead(second.head)
    expect(second.getMany).toHaveBeenCalledTimes(1)
  })

  it('compares overlapping subscriptions against their own initial values', async () => {
    const storage = { '0xaa': '0x01', '0xbb': '0x02' }
    const first = storageBlock('0x01', storage)
    const headState = new HeadState(first.head)
    const original = vi.fn()
    const recent = vi.fn()

    await headState.subscribeStorage(['0xaa', '0xbb'], original)
    storage['0xaa'] = '0x03'
    await headState.subscribeStorage(['0xaa'], recent)
    const second = storageBlock('0x02', storage)
    await headState.setHead(second.head)

    expect(second.getMany.mock.calls).toEqual([[['0xaa', '0xbb']]])
    expect(original.mock.calls).toEqual([[second.head, [['0xaa', '0x03']]]])
    expect(recent).not.toHaveBeenCalled()
  })

  it('ignores late reads after a newer head or an unsubscribe', async () => {
    const first = storageBlock('0x01', {})
    const delayed = storageBlock('0x02', {})
    const latest = storageBlock('0x03', { '0xaa': '0x03' })
    const headState = new HeadState(first.head)
    const notify = vi.fn()
    const id = await headState.subscribeStorage(['0xaa'], notify)

    const slow = Promise.withResolvers<string[]>()
    delayed.getMany.mockReturnValueOnce(slow.promise)
    const older = headState.setHead(delayed.head)
    await headState.setHead(latest.head)
    slow.resolve(['0x02'])
    await older

    const rollback = headState.setHead(first.head)
    headState.unsubscribeStorage(id)
    await rollback
    expect(notify.mock.calls).toEqual([[latest.head, [['0xaa', '0x03']]]])
  })

  it('retries initialization on a new head and releases a failed subscription', async () => {
    const first = storageBlock('0x01', {})
    const pending = Promise.withResolvers<string[]>()
    first.getMany.mockReturnValueOnce(pending.promise)
    const second = storageBlock('0x02', { '0xbb': '0x22' })
    const headState = new HeadState(first.head)
    const initial = vi.fn()
    const ready = headState.subscribeStorage(['0xbb'], initial, { initial: true })
    await headState.setHead(second.head)
    pending.resolve(['0x11'])
    headState.unsubscribeStorage(await ready)
    expect(initial.mock.calls).toEqual([[second.head, [['0xbb', '0x22']]]])

    second.getMany.mockRejectedValueOnce(new Error('read failed'))
    const provider = new ChopsticksProvider({ head: second.head, headState } as Blockchain)
    await expect(provider.subscribe('state_storage', 'state_subscribeStorage', [['0xbb']], initial)).rejects.toThrow(
      'read failed',
    )
    await headState.setHead(first.head)
    expect(first.getMany).toHaveBeenCalledTimes(1)
  })
})

it('reads child storage in batches from another Chopsticks provider', async () => {
  const child = `0x3a6368696c645f73746f726167653a64656661756c743a${'ab'.repeat(32)}` as const
  const present = `${child}01` as const
  const missing = `${child}02` as const
  const getMany = vi.fn(async (keys: string[]) => keys.map((key) => (key === present ? '0xff' : undefined)))
  const getBlock = vi.fn(async (hash: string) => (hash === '0x11' ? { getMany } : undefined))
  const api = new Api(new ChopsticksProvider({ getBlock } as unknown as Blockchain))
  expect(await api.getStorageBatch(child, [missing, present, present], '0x11')).toEqual([
    [missing, null],
    [present, '0xff'],
    [present, '0xff'],
  ])
  await expect(api.getStorageBatch(child, [present], '0x22')).rejects.toThrow('Block 0x22 not found')
  expect(getMany.mock.calls).toEqual([[[missing, present, present]]])
})
