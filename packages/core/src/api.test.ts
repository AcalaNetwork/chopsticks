import { WsProvider } from '@polkadot/rpc-provider'
import RpcError from '@polkadot/rpc-provider/coder/error'
import type { ProviderInterface } from '@polkadot/rpc-provider/types'
import { expect, test, vi } from 'vitest'
import { Api } from './api.js'

test('handle invalid block hash', async () => {
  const api = new Api(new WsProvider('wss://acala-rpc.aca-api.network', 3_000))
  await api.isReady

  await expect(api.getHeader('0x')).rejects.toThrow('invalid length')
  expect(await api.getHeader('0xc87ae632b2cc4583a37659785f5098947acfdc6a36dbb07abcfa6ad694f97c5d')).toBeNull()
  expect(await api.getBlock('0xc87ae632b2cc4583a37659785f5098947acfdc6a36dbb07abcfa6ad694f97c5d')).toBeNull()
  expect(await api.getBlockHash(999999999)).toBeNull()
  expect(await api.getBlockHash()).toBeTruthy()
  expect(await api.getStorage('0x0001')).toBeNull()
  await expect(
    api.getKeysPaged('0x', 1, '0x', '0xc87ae632b2cc4583a37659785f5098947acfdc6a36dbb07abcfa6ad694f97c5d'),
  ).rejects.toThrow('Header was not found')

  await api.disconnect()
})

test('splits oversized storage batches and propagates a single-key failure', async () => {
  const limit = new RpcError('Response is too big', -32008)
  const send = vi
    .fn()
    .mockRejectedValueOnce(limit)
    .mockResolvedValueOnce([{ changes: [['0xaa', '0x01']] }])
    .mockResolvedValueOnce([{ changes: [['0xbb', null]] }])
    .mockRejectedValueOnce(limit)
  const api = new Api({ send } as unknown as ProviderInterface)

  await expect(api.getStorageBatch('0x', ['0xaa', '0xbb'])).resolves.toEqual([
    ['0xaa', '0x01'],
    ['0xbb', null],
  ])
  expect(send.mock.calls.map(([, params]) => params)).toEqual([[['0xaa', '0xbb']], [['0xaa']], [['0xbb']]])
  await expect(api.getStorageBatch('0x', ['0xaa'])).rejects.toBe(limit)
})
