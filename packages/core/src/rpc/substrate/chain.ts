import type { Header as CodecHeader } from '@polkadot/types/interfaces'
import { hexToNumber, isHex } from '@polkadot/util'
import type { HexString } from '@polkadot/util/types'

import type { Block } from '../../blockchain/block.js'
import { randomId } from '../../blockchain/head-state.js'
import type { Header } from '../../index.js'
import { type Handler, logger, ResponseError } from '../shared.js'

const processHeader = ({ parentHash, number, stateRoot, extrinsicsRoot, digest }: CodecHeader) => {
  return {
    parentHash: parentHash.toHex(),
    number: number.toHex(),
    stateRoot: stateRoot.toHex(),
    extrinsicsRoot: extrinsicsRoot.toHex(),
    digest: {
      logs: digest.logs.map((log) => log.toHex()),
    },
  }
}

/**
 * @param context
 * @param params - [`blockNumber` | `blockNumber[]` | null]
 *
 * @return Block hash | hash[] | null
 */
export const chain_getBlockHash: Handler<
  [number | HexString | number[] | HexString[] | null],
  HexString | (HexString | null)[] | null
> = async (context, [blockNumber]) => {
  const numbers = Array.isArray(blockNumber) ? blockNumber : [blockNumber]
  const hashes = await Promise.all(
    numbers.map((n) => (isHex(n, undefined, true) ? hexToNumber(n) : n)).map((n) => context.chain.getBlockAt(n)),
  ).then((blocks) => blocks.map((b) => b?.hash || null))
  return Array.isArray(blockNumber) ? hashes : hashes[0]
}

/**
 * @param context
 * @param params - [`blockhash`]
 *
 * @return Header - see `@polkadot/types/interfaces`
 */
export const chain_getHeader: Handler<[HexString], Header> = async (context, [hash]) => {
  const block = await context.chain.getBlock(hash)
  if (!block) {
    throw new ResponseError(1, `Block ${hash} not found`)
  }
  return processHeader(await block.header)
}

/**
 * @param context
 * @param params - [`blockhash`]
 *
 * @return Block header and extrinsics
 */
export const chain_getBlock: Handler<
  [HexString],
  { block: { header: Header; extrinsics: HexString[] }; justifications: null }
> = async (context, [hash]) => {
  const block = await context.chain.getBlock(hash)
  if (!block) {
    throw new ResponseError(1, `Block ${hash} not found`)
  }
  return {
    block: {
      header: processHeader(await block.header),
      extrinsics: await block.extrinsics,
    },
    justifications: null,
  }
}

/**
 * @param context
 *
 * @return head hash
 */
export const chain_getFinalizedHead: Handler<void, HexString> = async (context) => {
  return context.chain.head.hash
}

function subscribeHead(event: string): Handler<void, string> {
  return async ({ chain }, _params, { subscribe }) => {
    const id = randomId()
    const notify = subscribe(event, id, () => {
      clearTimeout(initialUpdate)
      chain.headState.unsubscribeHead(id)
    })
    const update = async (head: Block) => notify(processHeader(await head.header))
    chain.headState.subscribeHead(update, id)
    const initialUpdate = setTimeout(() => {
      void update(chain.head).catch((err) => logger.error({ err, event }, 'Initial head notification failed'))
    }, 50)
    return id
  }
}

export const chain_subscribeNewHead = subscribeHead('chain_newHead')
export const chain_subscribeFinalizedHeads = subscribeHead('chain_finalizedHead')

export const chain_unsubscribeNewHead: Handler<[string], void> = async (_context, [subid], { unsubscribe }) => {
  unsubscribe(subid)
}

export const chain_getHead = chain_getBlockHash
export const chain_subscribeNewHeads = chain_subscribeNewHead
export const chain_unsubscribeNewHeads = chain_unsubscribeNewHead
export const chain_unsubscribeFinalizedHeads = chain_unsubscribeNewHead
