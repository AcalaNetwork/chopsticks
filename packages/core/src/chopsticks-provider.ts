import type {
  ProviderInterface,
  ProviderInterfaceCallback,
  ProviderInterfaceEmitCb,
  ProviderInterfaceEmitted,
} from '@polkadot/rpc-provider/types'
import { EventEmitter } from 'eventemitter3'

import type { Blockchain } from './blockchain/index.js'
import type { Database } from './database.js'
import { defaultLogger } from './logger.js'
import { allHandlers, type SubscriptionManager } from './rpc/index.js'
import { setup } from './setup.js'

const logger = defaultLogger.child({ name: '[Chopsticks provider]' })

interface SubscriptionHandler {
  callback: ProviderInterfaceCallback
  type: string
}

interface Subscription extends SubscriptionHandler {
  onCancel?: () => void
}

/**
 * Provider for local chopsticks chain
 */
export class ChopsticksProvider implements ProviderInterface {
  #isConnected = false
  #eventemitter = new EventEmitter()
  #isReadyPromise: Promise<void>
  #subscriptions: Record<string, Subscription> = {}

  constructor(public readonly chain: Blockchain) {
    this.#isReadyPromise = this.connect()
  }

  static fromEndpoint = async (endpoint: string, block?: number | string | null, db?: Database) => {
    return new ChopsticksProvider(
      await setup({
        endpoint,
        mockSignatureHost: true,
        block,
        db,
      }),
    )
  }

  get hasSubscriptions(): boolean {
    return true
  }

  get isClonable(): boolean {
    return true
  }

  get isConnected(): boolean {
    return this.#isConnected
  }

  get isReady(): Promise<void> {
    return this.#isReadyPromise
  }

  clone = () => {
    return new ChopsticksProvider(this.chain)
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

  subscriptionManager = {
    subscribe: (method: string, subid: string, onCancel: () => void = () => {}) => {
      const sub = this.#subscriptions[subid]
      if (sub) {
        sub.onCancel = onCancel
      }

      return (data: any) => {
        logger.debug({ method, subid, data }, 'subscribe-callback')
        const sub = this.#subscriptions[subid]
        if (sub) {
          sub.callback(null, data)
        } else {
          logger.trace(`Unable to find active subscription=${subid}`)
        }
      }
    },
    unsubscribe: (subid: string) => {
      logger.debug({ subid }, 'unsubscribe-callback')
      const sub = this.#subscriptions[subid]
      if (sub) {
        sub.onCancel?.()
        delete this.#subscriptions[subid]
      } else {
        logger.trace(`Unable to find active subscription=${subid}`)
      }
    },
  }

  send = async <T>(
    method: string,
    params: unknown[],
    _isCacheable?: boolean,
    subscription?: SubscriptionHandler,
  ): Promise<T> => {
    logger.debug({ method, params }, 'send')
    const handler = allHandlers[method]
    if (!handler) throw new Error(`Unable to find rpc handler=${method}`)
    if (!subscription) return handler({ chain: this.chain }, params, this.subscriptionManager)

    let registeredId: string | undefined
    const manager: SubscriptionManager = {
      ...this.subscriptionManager,
      subscribe: (event, id, onCancel) => {
        this.#subscriptions[id] = { ...subscription }
        registeredId = id
        return this.subscriptionManager.subscribe(event, id, onCancel)
      },
    }
    try {
      const id = await handler({ chain: this.chain }, params, manager)
      if (!id) throw new Error(`Unable to subscribe=${method}`)
      return id
    } catch (err) {
      if (registeredId) manager.unsubscribe(registeredId)
      throw err
    }
  }

  subscribe(
    type: string,
    method: string,
    params: unknown[],
    callback: ProviderInterfaceCallback,
  ): Promise<number | string> {
    return this.send<string | number>(method, params, false, { callback, type })
  }

  async unsubscribe(_type: string, method: string, id: number | string): Promise<boolean> {
    if (!this.#subscriptions[id]) {
      logger.trace(`Unable to find active subscription=${id}`)
      return false
    }

    try {
      await this.send(method, [id])
      return !this.#subscriptions[id]
    } catch {
      return false
    }
  }
}
