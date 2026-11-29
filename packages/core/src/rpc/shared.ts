import type { HexString } from '@polkadot/util/types'
import { z } from 'zod'

import type { Blockchain } from '../blockchain/index.js'
import { defaultLogger } from '../logger.js'

export const logger = defaultLogger.child({ name: 'rpc' })

export const zHex = z.custom<HexString>((val: any) => /^0x\w+$/.test(val))
export const zHash = z.string().length(66).and(zHex)

export class ResponseError extends Error {
  code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'ResponseError'
    this.code = code
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
    }
  }
}

export interface Context {
  /**
   * The blockchain instance
   */
  chain: Blockchain
}

export interface SubscriptionManager {
  subscribe: (method: string, subid: string, onCancel?: () => void) => (data: any) => void
  unsubscribe: (subid: string) => void
}

/** Deliver subscription snapshots in head order, starting after local subscribe() resolves. */
export function orderedNotifications(manager: SubscriptionManager, event: string, id: string, onCancel: () => void) {
  let active = true
  let pending: Promise<void> | undefined
  const notify = manager.subscribe(event, id, () => {
    active = false
    onCancel()
  })
  return (payload: () => unknown) => {
    pending ??= new Promise((resolve) => setTimeout(resolve, 0))
    pending = pending
      .then(async () => {
        if (!active) return
        const data = await payload()
        if (active) notify(data)
      })
      .catch((err) => logger.error({ err, event }, 'Subscription notification failed'))
  }
}

export type Handler<TParams = any, TReturn = any> = (
  context: Context,
  params: TParams,
  subscriptionManager: SubscriptionManager,
) => Promise<TReturn>
export type Handlers = Record<string, Handler>
