import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Api } from './api.js'
import { GenesisProvider } from './genesis-provider.js'
import { destroyWorker } from './wasm-executor/index.js'

describe('genesis storage', () => {
  const provider = new GenesisProvider({
    id: 'test',
    name: 'Test',
    properties: {},
    genesis: { raw: { top: { '0xaa02': '0x02', '0xbb': '0x03', '0xaa': '0x', '0xaa01': '0x01' } } },
  })
  const api = new Api(provider)

  beforeAll(() => provider.getHeader())
  afterAll(destroyWorker)

  it('pages sorted keys and excludes an explicit cursor, including the prefix itself', async () => {
    await expect(provider.send('state_getKeysPaged', ['0xaa', 2])).resolves.toEqual(['0xaa', '0xaa01'])
    await expect(api.getKeysPaged('0xaa', 2, '0xaa')).resolves.toEqual(['0xaa01', '0xaa02'])
    await expect(api.getKeysPaged('0xaa', 2, '0xaa01')).resolves.toEqual(['0xaa02'])
    await expect(api.getKeysPaged('0xaa', 2, '0xbb')).resolves.toEqual([])
    await expect(provider._jsCallback.getNextKey('0xaa', '0xaa')).resolves.toBe('0xaa01')
  })

  it('returns a change set with ordered key/value pairs and nulls for missing keys', async () => {
    const keys = ['0xaa02', '0xff', '0xaa'] as const
    const changes = [
      ['0xaa02', '0x02'],
      ['0xff', null],
      ['0xaa', '0x'],
    ]
    await expect(provider.send('state_queryStorageAt', [keys])).resolves.toEqual([
      { block: provider.blockHash, changes },
    ])
    await expect(api.getStorageBatch('0x', [...keys], provider.blockHash)).resolves.toEqual(changes)
    await expect(api.getStorage('0xff')).resolves.toBeNull()
  })
})
