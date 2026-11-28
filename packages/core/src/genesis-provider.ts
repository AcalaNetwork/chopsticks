import type {
  ProviderInterface,
  ProviderInterfaceCallback,
  ProviderInterfaceEmitCb,
  ProviderInterfaceEmitted,
} from '@polkadot/rpc-provider/types'
import type { HexString } from '@polkadot/util/types'
import { EventEmitter } from 'eventemitter3'
import _ from 'lodash'

import { defaultLogger, isPrefixedChildKey } from './index.js'
import { type Genesis, genesisSchema } from './schema/index.js'
import { calculateStateRoot, emptyTaskHandler, type JsCallback } from './wasm-executor/index.js'

/**
 * Provider to start a chain from genesis
 */
export class GenesisProvider implements ProviderInterface {
  #isConnected = false

  #eventemitter = new EventEmitter()
  #isReadyPromise: Promise<void>

  #genesis: Genesis
  #stateRoot: Promise<HexString>
  readonly #storageKeys: HexString[]

  public genesisHeaderLogs: HexString[] = []

  /**
   * @ignore
   * Create a genesis provider
   *
   * @param genesis - genesis file
   * @requires genesis provider
   */
  constructor(genesis: Genesis) {
    this.#genesis = genesisSchema.parse(genesis)
    const storage = this.#genesis.genesis.raw.top
    this.#storageKeys = Object.keys(storage).sort() as HexString[]
    this.#stateRoot = calculateStateRoot(Object.entries(storage) as [HexString, HexString][], 1)
    this.#isReadyPromise = this.connect()
  }

  get isClonable(): boolean {
    return true
  }

  clone = (): GenesisProvider => {
    return new GenesisProvider(this.#genesis)
  }

  get hasSubscriptions(): boolean {
    return false
  }

  get isConnected(): boolean {
    return this.#isConnected
  }

  get isReady(): Promise<void> {
    return this.#isReadyPromise
  }

  connect = async (): Promise<void> => {
    this.#isConnected = true
    this.#eventemitter.emit('connected')
  }

  disconnect = async (): Promise<void> => {
    this.#isConnected = false
    this.#eventemitter.emit('disconnected')
  }

  on = (type: ProviderInterfaceEmitted, sub: ProviderInterfaceEmitCb): (() => void) => {
    this.#eventemitter.on(type, sub)

    return (): void => {
      this.#eventemitter.removeListener(type, sub)
    }
  }

  get blockHash(): HexString {
    return '0x4545454545454545454545454545454545454545454545454545454545454545'
  }

  getHeader = async () => {
    return {
      number: '0x0' as HexString,
      stateRoot: await this.#stateRoot,
      parentHash: '0x4545454545454545454545454545454545454545454545454545454545454545',
      extrinsicsRoot: '0x03170a2e7597b7b7e3d84c05391d139a62b157e78786d8c082f29dcf4c111314',
      digest: {
        logs: this.genesisHeaderLogs,
      },
    }
  }

  getBlock = async () => {
    return {
      block: {
        header: await this.getHeader(),
        extrinsics: [],
      },
    }
  }

  #getKeysPaged(prefix: HexString, size: number, start?: HexString) {
    if (isPrefixedChildKey(prefix)) {
      defaultLogger.warn({ prefix, start }, 'genesis child storage not supported')
      return []
    }
    const index =
      start && start >= prefix ? _.sortedLastIndex(this.#storageKeys, start) : _.sortedIndex(this.#storageKeys, prefix)
    const keys: HexString[] = []
    for (let i = index; i < this.#storageKeys.length && keys.length < size; i++) {
      const key = this.#storageKeys[i]
      if (!key.startsWith(prefix)) break
      keys.push(key)
    }
    return keys
  }

  get _jsCallback(): JsCallback {
    const storage = this.#genesis.genesis.raw.top
    return {
      ...emptyTaskHandler,
      getStorage: async (key: HexString) => {
        if (isPrefixedChildKey(key)) {
          defaultLogger.warn({ key }, 'genesis child storage not supported')
          return undefined
        }
        return storage[key]
      },
      getNextKey: async (prefix: HexString, key: HexString) => this.#getKeysPaged(prefix, 1, key)[0],
    }
  }

  send = async (method: string, params: unknown[], _isCacheable?: boolean): Promise<any> => {
    await this.isReady
    switch (method) {
      case 'system_properties':
        return this.#genesis.properties
      case 'system_chain':
        return this.#genesis.id
      case 'system_name':
        return this.#genesis.name
      case 'chain_getHeader':
        return this.getHeader()
      case 'chain_getBlock':
        return this.getBlock()
      case 'chain_getBlockHash':
      case 'chain_getFinalizedHead':
        return this.blockHash
      case 'state_getKeysPaged':
      case 'state_getKeysPagedAt': {
        if (params.length < 2) throw Error('invalid params')
        const [prefix, size, start] = params as [HexString | null, number, HexString?]
        return this.#getKeysPaged(prefix ?? '0x', size, start)
      }
      case 'state_getStorage':
      case 'state_getStorageAt': {
        if (params.length < 1) throw Error('invalid params')
        return this.#genesis.genesis.raw.top[params[0] as HexString] ?? null
      }
      case 'state_queryStorageAt': {
        if (params.length < 1) throw Error('invalid params')
        const [keys, hash] = params as [HexString[], HexString?]
        const changes = keys.map((key) => [key, this.#genesis.genesis.raw.top[key] ?? null])
        return [{ block: hash ?? this.blockHash, changes }]
      }
      default:
        throw Error(`${method} not implemented`)
    }
  }

  subscribe = async (
    _type: string,
    _method: string,
    _params: unknown[],
    _cb: ProviderInterfaceCallback,
  ): Promise<number | string> => {
    throw Error('unimplemented')
  }

  unsubscribe = async (_type: string, _method: string, _id: number | string): Promise<boolean> => {
    throw Error('unimplemented')
  }
}
