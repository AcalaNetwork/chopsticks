import { getCurrentTimestamp, getSlotDuration } from '@acala-network/chopsticks-core/utils/index.js'
import { timeTravel } from '@acala-network/chopsticks-core/utils/time-travel.js'
import { describe, expect, it } from 'vitest'

import networks from './networks.js'

describe.each(['polkadot', 'acala'])('Can time-travel on %s', async (name) => {
  const { chain, ws } = await networks[name as keyof typeof networks]()

  it.each(['Jan 1, 2020', 'Nov 30, 2022', 'Dec 22, 2022', 'Jan 1, 2024'])('%s', async (date) => {
    const timestamp = Date.parse(date)

    await timeTravel(chain, timestamp)

    expect(await getCurrentTimestamp(chain.head)).eq(BigInt(timestamp))

    const meta = await chain.head.meta
    if (meta.consts.babe) {
      const read = async (query: any) => Number(await chain.head.read('u64', query))
      const slots = (await read(meta.query.babe.currentSlot)) - (await read(meta.query.babe.genesisSlot))
      // the epoch is zero before genesis
      const epoch = Math.floor(Math.max(0, slots) / Number(meta.consts.babe.epochDuration))
      expect(await read(meta.query.babe.epochIndex)).eq(epoch)
    }

    // can build block successfully
    await ws.send('dev_newBlock', [])

    expect(await getCurrentTimestamp(chain.head)).eq(BigInt(timestamp + (await getSlotDuration(chain.head))))
  })
})
