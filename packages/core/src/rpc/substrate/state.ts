import { stringToHex } from '@polkadot/util'
import type { HexString } from '@polkadot/util/types'

import type { Block } from '../../blockchain/block.js'
import { randomId } from '../../blockchain/head-state.js'
import { defaultLogger } from '../../logger.js'
import { isPrefixedChildKey, prefixedChildKey, stripChildPrefix } from '../../utils/index.js'
import type { RuntimeVersion } from '../../wasm-executor/index.js'
import { buildReadProof } from '../read-proof.js'
import { type Context, type Handler, ResponseError, type SubscriptionManager } from '../shared.js'

const logger = defaultLogger.child({ name: 'rpc-state' })

/**
 * @param context
 * @param params - [`blockhash`]
 *
 * @return runtime version
 */
export const state_getRuntimeVersion: Handler<[HexString], RuntimeVersion | null> = async (context, [hash]) => {
  const block = await context.chain.getBlock(hash)
  return block?.runtimeVersion || null
}

/**
 * @param context
 * @param params - [`blockhash`]
 *
 * @return metadata
 */
export const state_getMetadata: Handler<[HexString], HexString | null> = async (context, [hash]) => {
  const block = await context.chain.getBlock(hash)
  return block?.metadata || null
}

/**
 * @param context
 * @param params - [`key`, `blockhash`]
 *
 * @return storage value
 */
export const state_getStorage: Handler<[HexString, HexString], string | null> = async (context, [key, hash]) => {
  const block = await context.chain.getBlock(hash)
  return (await block?.get(key)) ?? null
}

/**
 * @param context
 * @param params - [`prefix`, `pageSize`, `startKey`, `blockhash`]
 *
 * @return paged keys
 */
export const state_getKeysPaged: Handler<[string, number, string, HexString], string[] | undefined> = async (
  context,
  [prefix, pageSize, startKey, hash],
) => {
  const block = await context.chain.getBlock(hash)
  return block?.getKeysPaged({ prefix, pageSize, startKey })
}

/**
 * @param context
 * @param params - [`keys`, `blockhash`]
 *
 * @return storage values
 */
export const state_queryStorageAt: Handler<
  [string[], HexString],
  | []
  | [
      {
        block: HexString
        changes: [string, string | null][]
      },
    ]
> = async (context, [keys, hash]) => {
  const block = await context.chain.getBlock(hash)
  if (!block) {
    return []
  }
  const values = await block.getMany(keys)
  return [{ block: block.hash, changes: keys.map((key, i) => [key, values[i] ?? null]) }]
}

/**
 * @param context
 * @param params - [`method`, `data`, `blockhash`]
 *
 * @return result in hash
 */
export const state_call: Handler<[HexString, HexString, HexString], HexString> = async (
  context,
  [method, data, hash],
) => {
  const block = await context.chain.getBlock(hash)
  if (!block) {
    throw new ResponseError(1, `Block ${hash} not found`)
  }
  const resp = await block.call(method, [data])
  return resp.result
}

/**
 * @param context
 * @param params - [`keys`, `blockhash?`]
 *
 * @return `{ at, proof }` — proof is a list of SCALE-encoded trie nodes.
 *
 * Spec-compatible response shape. The composed proof's root diverges from
 * `chain_getHeader(at).state_root` once local overrides are applied (see `buildReadProof`);
 * callers that need the recomputed root should use chopsticks's `dev_getReadProof`.
 * Child-storage keys are rejected — use `state_getChildReadProof`.
 */
export const state_getReadProof: Handler<
  [HexString[], HexString | undefined],
  { at: HexString; proof: HexString[] }
> = async (context, [keys, hash]) => {
  const { at, proof } = await buildReadProof(context, keys, hash)
  return { at, proof }
}

async function subscribeState(
  { chain }: Context,
  manager: SubscriptionManager,
  keys: string[],
  event: string,
  payload: (head: Block, changes: [string, string | null][]) => unknown,
) {
  const id = randomId()
  const notify = manager.subscribe(event, id, () => chain.headState.unsubscribeStorage(id))
  let pending: Promise<void> | undefined
  try {
    await chain.headState.subscribeStorage(
      keys,
      (head, changes) => {
        // Send the initial notification after the RPC response, then deliver later heads in order.
        pending ??= new Promise((resolve) => setTimeout(resolve, 0))
        pending = pending
          .then(async () => notify(await payload(head, changes)))
          .catch((err) => logger.error({ err, event }, 'State subscription notification failed'))
      },
      { id, initial: true },
    )
    return id
  } catch (error) {
    manager.unsubscribe(id)
    throw error
  }
}

export const state_subscribeRuntimeVersion: Handler<[], string> = (context, _params, manager) =>
  subscribeState(context, manager, [stringToHex(':code')], 'state_runtimeVersion', (head) => head.runtimeVersion)

export const state_subscribeStorage: Handler<[string[]], string> = (context, [keys], manager) =>
  subscribeState(context, manager, keys, 'state_storage', (head, changes) => ({ block: head.hash, changes }))

export const state_unsubscribeStorage: Handler<[string], void> = async (_context, [id], { unsubscribe }) => {
  unsubscribe(id)
}

export const state_unsubscribeRuntimeVersion = state_unsubscribeStorage

/**
 * @param context
 * @param params - [`child`, `key`, `blockhash`]
 *
 * @return storage valuse
 */
export const childstate_getStorage: Handler<[HexString, HexString, HexString], string | null> = async (
  context,
  [child, key, hash],
) => {
  if (!isPrefixedChildKey(child)) {
    throw new ResponseError(-32000, 'Client error: Invalid child storage key')
  }
  const block = await context.chain.getBlock(hash)
  const value = await block?.get(prefixedChildKey(child, key))
  return value || null
}

/**
 * @param context
 * @param params - [`child`, `prefix`, `pageSize`, `startKey`, `blockhash`]
 *
 * @return paged keys
 */
export const childstate_getKeysPaged: Handler<
  [HexString, HexString, number, HexString, HexString],
  HexString[] | undefined
> = async (context, [child, prefix, pageSize, startKey, hash]) => {
  if (!isPrefixedChildKey(child)) {
    throw new ResponseError(-32000, 'Client error: Invalid child storage key')
  }
  const block = await context.chain.getBlock(hash)
  return block
    ?.getKeysPaged({ prefix: prefixedChildKey(child, prefix), pageSize, startKey: prefixedChildKey(child, startKey) })
    .then((keys: any[]) => keys.map(stripChildPrefix))
}

export const state_getStorageAt = state_getStorage
