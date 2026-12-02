import { connectVertical, setStorage } from '@acala-network/chopsticks-core'
import type { DownwardMessage } from '@acala-network/chopsticks-core/blockchain/txpool.js'
import { connectDownward } from '@acala-network/chopsticks-core/xcm/downward.js'
import { connectUpward } from '@acala-network/chopsticks-core/xcm/upward.js'
import { describe, expect, it } from 'vitest'

import { check, checkSystemEvents, setupContext, testingPairs } from './helper.js'
import networks, { type Network } from './networks.js'

const downwardMessages: DownwardMessage[] = [
  {
    sentAt: 1,
    msg: '0x0210010400010000078155a74e390a1300010000078155a74e39010300286bee0d01000400010100c0cbffafddbe39f71f0190c2369adfc59eaa4c81a308ebcad88cdd9c400ba57c',
  },
]

describe('XCM', async () => {
  const withNetwork = async (network: () => Promise<Network>, test: (network: Network) => Promise<void>) => {
    const context = await network()
    try {
      await test(context)
    } finally {
      await context.teardown()
    }
  }

  const withXcmNetworks = async (test: (context: { acala: Network; polkadot: Network }) => Promise<void>) => {
    let acala: Network | undefined
    let polkadot: Network | undefined

    try {
      acala = await networks.acala()
      polkadot = await networks.polkadot()
      await test({ acala, polkadot })
    } finally {
      try {
        await polkadot?.teardown()
      } finally {
        await acala?.teardown()
      }
    }
  }

  it('connectVertical forwards paged downward messages from Westend to Asset Hub', async ({ onTestFinished }) => {
    const db = !process.env.RUN_TESTS_WITHOUT_DB ? 'e2e-tests-db.sqlite' : undefined
    const relay = await setupContext({ endpoint: 'https://westend-rpc.polkadot.io', blockNumber: 34_007_409, db })
    onTestFinished(relay.teardown)
    const assetHub = await setupContext({
      endpoint: 'https://westend-asset-hub-rpc.polkadot.io',
      blockNumber: 20_151_936,
      db,
    })
    onTestFinished(assetHub.teardown)

    expect(relay.api.query.dmp.downwardMessageQueues).toBeUndefined()
    await connectVertical(relay.chain, assetHub.chain)

    // Seed a page on the next finalized relay block before advancing the fork to it.
    const nextHash = '0xd65facaccb2ef630502781f48a3df41bd0ab2182b8c982d5ea75b51133d64338'
    const message = { sentAt: relay.chain.head.number + 1, msg: '0x0500' }
    await relay.dev.setStorage(
      {
        Dmp: {
          DownwardMessageQueueMeta: [[[1000], { firstFull: 0, firstFree: 1 }]],
          DownwardMessageQueuePages: [[[1000, 0], message]],
        },
      },
      nextHash,
    )
    await relay.dev.setHead(nextHash)
    expect(assetHub.chain.txPool.dmp).toEqual([message])
  })

  it('Acala handles downward messages', async () => {
    await withNetwork(networks.acala, async (acala) => {
      await acala.chain.newBlock({ downwardMessages })
      await checkSystemEvents(acala).toMatchSnapshot()
    })
  })

  it('Polkadot send downward messages to Acala', async () => {
    await withXcmNetworks(async ({ acala, polkadot }) => {
      await connectDownward(polkadot.chain, acala.chain)

      const { alice } = testingPairs()

      await polkadot.dev.setStorage({
        System: {
          Account: [[[alice.address], { data: { free: 1000 * 1e10 } }]],
        },
      })

      await polkadot.api.tx.xcmPallet
        .reserveTransferAssets(
          { V0: { X1: { Parachain: 2000 } } },
          {
            V0: {
              X1: {
                AccountId32: {
                  network: 'Any',
                  id: alice.addressRaw,
                },
              },
            },
          },
          {
            V0: [
              {
                ConcreteFungible: { id: 'Null', amount: 100e10 },
              },
            ],
          },
          0,
        )
        .signAndSend(alice)

      await polkadot.chain.newBlock()
      await checkSystemEvents(polkadot).toMatchSnapshot()

      await acala.chain.newBlock()
      await checkSystemEvents(acala).toMatchSnapshot()
    })
  })

  it('Acala send upward messages to Polkadot', async () => {
    await withXcmNetworks(async ({ acala, polkadot }) => {
      await connectUpward(acala.chain, polkadot.chain)

      const { alice } = testingPairs()

      await setStorage(acala.chain, {
        System: {
          Account: [[[alice.address], { data: { free: 1000 * 1e10 } }]],
        },
        Tokens: {
          Accounts: [[[alice.address, { token: 'DOT' }], { free: 1000e10 }]],
        },
      })

      await check(polkadot.api.query.system.account(alice.address)).toMatchSnapshot()
      await check(acala.api.query.system.account(alice.address)).toMatchSnapshot()
      await check(acala.api.query.tokens.accounts(alice.address, { token: 'DOT' })).toMatchSnapshot()

      await acala.api.tx.xTokens
        .transfer(
          {
            Token: 'DOT',
          },
          10e10,
          {
            V1: {
              parents: 1,
              interior: {
                X1: {
                  AccountId32: {
                    network: 'Any',
                    id: alice.addressRaw,
                  },
                },
              },
            },
          },
          {
            Unlimited: null,
          },
        )
        .signAndSend(alice)

      await acala.chain.newBlock()
      await checkSystemEvents(acala).toMatchSnapshot()
      await check(acala.api.query.tokens.accounts(alice.address, { token: 'DOT' })).toMatchSnapshot()

      await polkadot.chain.newBlock()

      await check(polkadot.api.query.system.account(alice.address)).toMatchSnapshot()
      await checkSystemEvents(polkadot).toMatchSnapshot()
    })
  })
})
