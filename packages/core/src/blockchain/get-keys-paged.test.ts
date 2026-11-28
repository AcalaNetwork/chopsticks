import type { ProviderInterface } from '@polkadot/rpc-provider/types'
import type { HexString } from '@polkadot/util/types'
import { describe, expect, it, vi } from 'vitest'
import { Api } from '../api.js'
import type { Database } from '../database.js'
import { RemoteStorageLayer, StorageLayer, type StorageValue, StorageValueKind } from './storage-layer.js'

describe('getKeysPaged', () => {
  const hash = '0x1111111111111111111111111111111111111111111111111111111111111111'

  const remoteKeys = [
    '0x0000000000000000000000000000000000000000000000000000000000000000_00',
    '0x0000000000000000000000000000000000000000000000000000000000000000_03',
    '0x0000000000000000000000000000000000000000000000000000000000000000_04',
    '0x1111111111111111111111111111111111111111111111111111111111111111_01',
    '0x1111111111111111111111111111111111111111111111111111111111111111_02',
    '0x1111111111111111111111111111111111111111111111111111111111111111_03',
    '0x1111111111111111111111111111111111111111111111111111111111111111_06',
    '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    '0x2222222222222222222222222222222222222222222222222222222222222222_21',
    '0x2222222222222222222222222222222222222222222222222222222222222222_23',
    '0x2222222222222222222222222222222222222222222222222222222222222222_26',
    '0x94533e05c34400caee0d8976774f0dd064443ba500633e46053c7a0a68b8ef3392a72b59fc8b67b702000001a12dfa1fa4ab9a0000',
  ]

  const api = {
    getKeysPaged: async (prefix: string, size: number, start: string) =>
      remoteKeys.filter((key) => key.startsWith(prefix) && key > start).slice(0, size),
  }
  const remoteLayer = new RemoteStorageLayer(api as Api, hash, undefined)
  const storageLayer = new StorageLayer(remoteLayer)

  it('pages an overlay with only inherited keys', async () => {
    expect(
      await storageLayer.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        1,
        '0x1111111111111111111111111111111111111111111111111111111111111111',
      ),
    ).toEqual(['0x1111111111111111111111111111111111111111111111111111111111111111_01'])

    expect(
      await storageLayer.getKeysPaged(
        '0x2222222222222222222222222222222222222222222222222222222222222222',
        4,
        '0x2222222222222222222222222222222222222222222222222222222222222222',
      ),
    ).toEqual([
      '0x2222222222222222222222222222222222222222222222222222222222222222_21',
      '0x2222222222222222222222222222222222222222222222222222222222222222_23',
      '0x2222222222222222222222222222222222222222222222222222222222222222_26',
    ])

    expect(
      await storageLayer.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111_02',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_03',
      '0x1111111111111111111111111111111111111111111111111111111111111111_06',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    ])

    expect(
      await storageLayer.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        2,
        '0x1111111111111111111111111111111111111111111111111111111111111111_04',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_06',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    ])

    expect(
      await storageLayer.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        2,
        '0x1111111111111111111111111111111111111111111111111111111111111111_07',
      ),
    ).toEqual([])
  })

  it('remote layer works', async () => {
    expect(
      await remoteLayer.getKeysPaged(
        '0x0000000000000000000000000000000000000000000000000000000000000000',
        10,
        '0x0000000000000000000000000000000000000000000000000000000000000000',
      ),
    ).toEqual([
      '0x0000000000000000000000000000000000000000000000000000000000000000_00',
      '0x0000000000000000000000000000000000000000000000000000000000000000_03',
      '0x0000000000000000000000000000000000000000000000000000000000000000_04',
    ])
    expect(
      await remoteLayer.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        3,
        '0x1111111111111111111111111111111111111111111111111111111111111111',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_01',
      '0x1111111111111111111111111111111111111111111111111111111111111111_02',
      '0x1111111111111111111111111111111111111111111111111111111111111111_03',
    ])

    expect(
      await remoteLayer.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111_03',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_06',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    ])
  })

  it('storage layer enforces the remote page size limit', async () => {
    const layer = new StorageLayer(storageLayer)
    layer.setAll([['0x1111111111111111111111111111111111111111111111111111111111111111_00', '0x00']])

    await expect(
      layer.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        1001,
        '0x1111111111111111111111111111111111111111111111111111111111111111',
      ),
    ).rejects.toThrow('pageSize must be less or equal to 1000')
  })

  it('updated values', async () => {
    const layer2 = new StorageLayer(storageLayer)
    layer2.setAll([['0x1111111111111111111111111111111111111111111111111111111111111111_04', '0x04']])
    expect(
      await layer2.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111_03',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_04',
      '0x1111111111111111111111111111111111111111111111111111111111111111_06',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    ])

    expect(
      await layer2.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        4,
        '0x1111111111111111111111111111111111111111111111111111111111111111',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_01',
      '0x1111111111111111111111111111111111111111111111111111111111111111_02',
      '0x1111111111111111111111111111111111111111111111111111111111111111_03',
      '0x1111111111111111111111111111111111111111111111111111111111111111_04',
    ])

    layer2.setAll([['0x1111111111111111111111111111111111111111111111111111111111111111_00', '0x00']])
    expect(
      await layer2.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_00',
      '0x1111111111111111111111111111111111111111111111111111111111111111_01',
      '0x1111111111111111111111111111111111111111111111111111111111111111_02',
      '0x1111111111111111111111111111111111111111111111111111111111111111_03',
      '0x1111111111111111111111111111111111111111111111111111111111111111_04',
      '0x1111111111111111111111111111111111111111111111111111111111111111_06',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    ])

    expect(
      await layer2.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111_04',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_06',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    ])

    expect(
      await layer2.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111_07',
      ),
    ).toEqual([])

    const layer3 = new StorageLayer(layer2)
    layer3.setAll([
      ['0x1111111111111111111111111111111111111111111111111111111111111111_03', '0x03'],
      ['0x1111111111111111111111111111111111111111111111111111111111111111_04', null],
      ['0x1111111111111111111111111111111111111111111111111111111111111111_06', '0x06'],
    ])

    expect(
      await layer3.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111_02',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_03',
      '0x1111111111111111111111111111111111111111111111111111111111111111_06',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
    ])

    const layer4 = new StorageLayer(layer3)
    layer4.setAll([
      ['0x1111111111111111111111111111111111111111111111111111111111111111_03', null],
      ['0x1111111111111111111111111111111111111111111111111111111111111111_04', '0x04'],
      ['0x1111111111111111111111111111111111111111111111111111111111111111_06', null],
      ['0x1111111111111111111111111111111111111111111111111111111111111111_08', '0x08'],
    ])

    expect(
      await layer4.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111_02',
      ),
    ).toEqual([
      '0x1111111111111111111111111111111111111111111111111111111111111111_04',
      '0x1111111111111111111111111111111111111111111111111111111111111111_07',
      '0x1111111111111111111111111111111111111111111111111111111111111111_08',
    ])

    const layer5 = new StorageLayer(layer4)
    layer5.setAll([
      ['0x1111111111111111111111111111111111111111111111111111111111111111', StorageValueKind.DeletedPrefix],
      ['0x1111111111111111111111111111111111111111111111111111111111111111_09', '0x09'],
    ])
    expect(
      await layer5.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111',
      ),
    ).toEqual(['0x1111111111111111111111111111111111111111111111111111111111111111_09'])

    const layer6 = new StorageLayer(layer5)
    layer6.setAll([
      ['0x1111111111111111111111111111111111111111111111111111111111111111', StorageValueKind.DeletedPrefix],
    ])
    expect(
      await layer6.getKeysPaged(
        '0x1111111111111111111111111111111111111111111111111111111111111111',
        10,
        '0x1111111111111111111111111111111111111111111111111111111111111111',
      ),
    ).toEqual([])

    layer6.setAll([
      [
        '0x94533e05c34400caee0d8976774f0dd064443ba500633e46053c7a0a68b8ef3392a72b59fc8b67b7020000e8d2a526a4a22d1e0300000000',
        '0x01',
      ],
      [
        '0x99971b5749ac43e0235e41b0d37869188ee7418a6531173d60d1f6a82d8f4d5143ce24f679759c60d1cd42f70aeae77f6d6f646c6163612f636470740000000000000000000000000000000000000000d67c5ba80ba065480001',
        '0x01',
      ],
    ])

    expect(
      await layer6.getKeysPaged(
        '0x94533e05c34400caee0d8976774f0dd064443ba500633e46053c7a0a68b8ef3392a72b59fc8b67b7020000',
        10,
        '0x94533e05c34400caee0d8976774f0dd064443ba500633e46053c7a0a68b8ef3392a72b59fc8b67b7020000',
      ),
    ).toEqual([
      '0x94533e05c34400caee0d8976774f0dd064443ba500633e46053c7a0a68b8ef3392a72b59fc8b67b702000001a12dfa1fa4ab9a0000',
      '0x94533e05c34400caee0d8976774f0dd064443ba500633e46053c7a0a68b8ef3392a72b59fc8b67b7020000e8d2a526a4a22d1e0300000000',
    ])
  })

  it('keeps the earliest candidate across an empty overlay and a remote parent', async () => {
    const layer = new StorageLayer(new StorageLayer(remoteLayer))
    const prefix = '0x1111111111111111111111111111111111111111111111111111111111111111'
    const knownBest = `${prefix}_00`
    expect(await layer.findNextKey(prefix, prefix, knownBest)).toBe(knownBest)
  })

  it('firstKey is checked properly', async () => {
    const layer2 = new StorageLayer(storageLayer)
    layer2.setAll([
      ['0x1111111111111111111111111111111111111111111111111111111111111111_00', '0x00'],
      ['0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2', '0x00'],
    ])

    expect(
      await layer2.getKeysPaged(
        '0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2',
        1,
        '0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2',
      ),
    ).toEqual([])

    const layer3 = new StorageLayer(layer2)
    layer3.setAll([['0x1111111111111111111111111111111111111111111111111111111111111111_01', '0x01']])

    expect(
      await layer3.getKeysPaged(
        '0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2',
        1,
        '0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2',
      ),
    ).toEqual([])

    layer3.setAll([['0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2_01', '0x01']])
    expect(
      await layer3.getKeysPaged(
        '0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2',
        1,
        '0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2',
      ),
    ).toEqual(['0xcd710b30bd2eab0352ddcc26417aa19463c716fb8fff3de61a883bb76adb34a2_01'])
  })

  it('deleted key is ignored', async () => {
    const pages = [
      {
        1: '0x1',
        2: '0x2',
        3: '0x3',
        8: '0x8',
      },
      {
        3: StorageValueKind.Deleted,
        7: '0x7',
      },
      {
        1: StorageValueKind.Deleted,
        7: '0x77',
        8: StorageValueKind.Deleted,
        9: '0x9',
      },
      {
        3: '0x33',
        4: '0x4',
      },
    ]

    const prefix = '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff'
    const makeKey = (x: string) => `${prefix}_${Number(x).toString().padStart(2, '0')}`

    // build layers
    const layers: StorageLayer[] = []
    for (const page of pages) {
      const layer = new StorageLayer(layers[layers.length - 1])
      layer.setAll(Object.entries(page).map(([k, v]) => [makeKey(k), v] as [string, StorageValue]))
      layers.push(layer)
    }

    // last layer
    expect(await layers[3].getKeysPaged(prefix, 100, prefix)).toEqual([
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_02',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_03',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_04',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_07',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_09',
    ])

    expect(
      await layers[3].getKeysPaged(
        prefix,
        100,
        '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_05',
      ),
    ).toEqual([
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_07',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_09',
    ])

    expect(
      await layers[3].getKeysPaged(
        prefix,
        100,
        '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_08',
      ),
    ).toEqual(['0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_09'])

    expect(
      // previous layer
      await layers[2].getKeysPaged(prefix, 100, prefix),
    ).toEqual([
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_02',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_07',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_09',
    ])

    expect(
      // previous layer
      await layers[1].getKeysPaged(prefix, 100, prefix),
    ).toEqual([
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_01',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_02',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_07',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_08',
    ])

    expect(
      // previous layer
      await layers[1].getKeysPaged(
        prefix,
        100,
        '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_02',
      ),
    ).toEqual([
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_07',
      '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff_08',
    ])
  })

  it('keeps an inherited deletion hidden after caching a read (#1063)', async () => {
    const prefix = '0xdead'
    const key = '0xdeadbeef'
    const parent = new StorageLayer()
    parent.set(key, '0x01')
    const child = new StorageLayer(parent)
    child.set(key, StorageValueKind.Deleted)
    const grandchild = new StorageLayer(child)

    expect(grandchild.deleted(key)).toBe(true)
    expect(await grandchild.getKeysPaged(prefix, 10, prefix)).toEqual([])

    const pendingRead = grandchild.get(key, true)
    expect(grandchild.deleted(key)).toBe(true)
    await expect(pendingRead).resolves.toBe(StorageValueKind.Deleted)

    expect(grandchild.deleted(key)).toBe(true)
    expect(await grandchild.getKeysPaged(prefix, 10, prefix)).toEqual([])
  })

  it('deletes local, cached, and pending values under a prefix', async () => {
    const prefix = '0xdead'
    const cachedKey = '0xdeadaa'
    const pendingKey = '0xdeadab'
    const localKeys = ['0xdeadba', '0xdeadbb']
    const parent = new StorageLayer()
    parent.setAll([
      [cachedKey, '0x01'],
      [pendingKey, '0x02'],
    ])
    const child = new StorageLayer(parent)
    child.setAll([
      [localKeys[0], '0x03'],
      [localKeys[1], '0x03'],
    ])

    await child.get(cachedKey, true)
    const pendingRead = child.get(pendingKey, true)
    child.set(prefix, StorageValueKind.DeletedPrefix)

    await expect(pendingRead).resolves.toBe('0x02')
    await expect(child.getMany([cachedKey, pendingKey, ...localKeys], true)).resolves.toEqual([
      StorageValueKind.Deleted,
      StorageValueKind.Deleted,
      StorageValueKind.Deleted,
      StorageValueKind.Deleted,
    ])
    expect(await child.getKeysPaged(prefix, 10, prefix)).toEqual([])
  })

  it('does not replace local writes with older pending reads', async () => {
    const getKey = '0xdeadaa'
    const getManyKey = '0xdeadbb'
    const parent = new StorageLayer()
    parent.setAll([
      [getKey, '0x01'],
      [getManyKey, '0x01'],
    ])
    const child = new StorageLayer(parent)

    const pendingRead = child.get(getKey, true)
    const pendingReads = child.getMany([getManyKey], true)
    child.setAll([
      [getKey, '0x02'],
      [getManyKey, '0x02'],
    ])

    await expect(pendingRead).resolves.toBe('0x01')
    await expect(pendingReads).resolves.toEqual(['0x01'])
    await expect(child.getMany([getKey, getManyKey], true)).resolves.toEqual(['0x02', '0x02'])
  })

  it('fuzz', async () => {
    const oddPrefix = '0x1111111111111111111111111111111111111111111111111111111111111111'
    const evenPrefix = '0x2222222222222222222222222222222222222222222222222222222222222222'
    const makeKey = (x: number) => `${x % 2 === 0 ? evenPrefix : oddPrefix}_${x.toString().padStart(2, '0')}`

    // create some random keys
    const pages: number[][] = []
    let p = Math.floor(Math.random() * 10) + 5
    while (p) {
      p--
      const page: number[] = []
      let i = Math.floor(Math.random() * 10) + 5
      while (i) {
        i--
        page.push(Math.floor(Math.random() * 30) + 1)
      }
      pages.push(page)
    }

    // build layers
    const layers: StorageLayer[] = []
    for (const page of pages) {
      const layer = new StorageLayer(layers[layers.length - 1])
      layer.setAll(page.map((x) => [makeKey(x), `0x${Number(x).toString(16)}`] as [string, StorageValue]))
      layers.push(layer)
    }

    const allKeys = [...new Set(pages.flat())].sort((a, b) => a - b).map(makeKey)

    const oddKeys = await layers[layers.length - 1].getKeysPaged(oddPrefix, 100, oddPrefix)
    expect(oddKeys, 'oddKeys').toEqual(allKeys.filter((x) => x.startsWith(oddPrefix)))

    const evenKeys = await layers[layers.length - 1].getKeysPaged(evenPrefix, 100, evenPrefix)
    expect(evenKeys, 'evenKeys').toEqual(allKeys.filter((x) => x.startsWith(evenPrefix)))
  })
})

describe('storage batch reads', () => {
  it('keeps a result slot for every key in a parentless overlay', async () => {
    const layer = new StorageLayer()
    layer.set('0xaa', '0x01')
    expect(await layer.getMany(['0xff', '0xaa', '0xee'], true)).toStrictEqual([undefined, '0x01', undefined])
  })

  it('groups child reads, reuses cached misses and returns values in request order', async () => {
    const hash = '0x11'
    const child = `0x3a6368696c645f73746f726167653a64656661756c743a${'ab'.repeat(32)}`
    const childKey = `${child}05`
    const send = vi.fn(async (method: string) =>
      method === 'childstate_getStorageEntries'
        ? ['0x03']
        : [
            {
              block: hash,
              changes: [
                ['0xbb', '0x02'],
                ['0xaa', '0x01'],
              ],
            },
          ],
    )
    const api = new Api({ send } as unknown as ProviderInterface)
    const saveStorageBatch = vi.fn(async () => {})
    const db = {
      queryStorage: async (blockHash: string, key: string) => (key === '0xcc' ? { blockHash, key, value: null } : null),
      saveStorageBatch,
    }
    const layer = new RemoteStorageLayer(api, hash, db as unknown as Database)

    expect(await layer.getMany(['0xaa', childKey, '0xcc', '0xbb', '0xaa'], true)).toEqual([
      '0x01',
      '0x03',
      undefined,
      '0x02',
      '0x01',
    ])
    expect(send.mock.calls).toEqual([
      ['state_queryStorageAt', [['0xaa', '0xbb'], hash], true],
      ['childstate_getStorageEntries', [child, ['0x05'], hash], true],
    ])
    expect(saveStorageBatch).toHaveBeenCalledWith([
      { blockHash: hash, key: '0xbb', value: '0x02' },
      { blockHash: hash, key: '0xaa', value: '0x01' },
      { blockHash: hash, key: childKey, value: '0x03' },
    ])
  })
})

describe('remote storage paging', () => {
  const hash = '0x1111111111111111111111111111111111111111111111111111111111111111'
  const prefix = '0x2222222222222222222222222222222222222222222222222222222222222222'
  const keys: HexString[] = [`${prefix}aa01`, `${prefix}aa02`, `${prefix}bb01`, `${prefix}bb02`]

  function makeLayer(remoteKeys = keys, persisted?: HexString[]) {
    const getKeysPaged = vi.fn(async (prefix: string, size: number, start: string) =>
      remoteKeys.filter((key) => key.startsWith(prefix) && key > start).slice(0, size),
    )
    const savePagedKeys = vi.fn()
    const db = persisted && {
      queryPagedKeys: async () => persisted,
      savePagedKeys,
      queryStorage: async (blockHash: HexString, key: HexString) => ({ blockHash, key, value: '0x01' }),
    }
    const layer = new RemoteStorageLayer({ getKeysPaged } as unknown as Api, hash, db as Database | undefined)
    return { layer, getKeysPaged, savePagedKeys }
  }

  it('fetches the first key after loading an empty persisted page', async () => {
    const { layer, savePagedKeys } = makeLayer(keys, [])
    expect(await layer.getKeysPaged(prefix, 1, prefix)).toEqual([keys[0]])
    expect(savePagedKeys).toHaveBeenCalledWith(hash, prefix, keys)
  })

  it('persists the entire first page when extending disk and memory hits', async () => {
    const { layer, getKeysPaged, savePagedKeys } = makeLayer(keys, [keys[0]])
    getKeysPaged.mockResolvedValueOnce([keys[1]])
    expect(await layer.getKeysPaged(prefix, 1, keys[0])).toEqual([keys[1]])
    expect(await layer.getKeysPaged(prefix, 3, prefix)).toEqual(keys.slice(0, 3))
    expect(savePagedKeys).toHaveBeenCalledWith(hash, prefix, keys)
  })

  it('serves single-key continuations across an upstream batch boundary', async () => {
    const entries = Array.from({ length: 1010 }, (_, i): HexString => `${prefix}${i.toString(16).padStart(4, '0')}`)
    const { layer, getKeysPaged } = makeLayer(entries)
    let cursor: HexString = prefix
    for (const key of entries) {
      expect(await layer.getKeysPaged(prefix, 1, cursor)).toEqual([key])
      cursor = key
    }
    expect(getKeysPaged).toHaveBeenCalledTimes(2)
    expect(await layer.getKeysPaged(prefix, 1, cursor)).toEqual([])
  })

  it('respects narrower prefixes and cursors from a different group (#1055)', async () => {
    const { layer } = makeLayer()
    await layer.getKeysPaged(prefix, 1, prefix)
    expect(await layer.getKeysPaged(`${prefix}aa`, 5, keys[1])).toEqual([])
    expect(await layer.getKeysPaged(hash, 5, keys[0])).toEqual([])
  })
})
