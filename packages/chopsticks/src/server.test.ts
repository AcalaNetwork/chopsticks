import { once } from 'node:events'
import { expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { createServer } from './server.js'

it('binds the next available port and closes active subscriptions on shutdown', async () => {
  const occupied = await createServer(async () => null, 0, '127.0.0.1')
  const cancel = vi.fn()
  try {
    const server = await createServer(
      async (_, manager) => {
        manager.subscribe('test', 'subscription', cancel)
        return 'subscription'
      },
      occupied.port,
      '127.0.0.1',
    )
    try {
      expect(server.port).toBeGreaterThan(occupied.port)
      expect(server.port).toBeLessThan(occupied.port + 10)
      const ws = new WebSocket(`ws://${server.addr}`)
      await once(ws, 'open')
      const received = once(ws, 'message')
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'subscribe', id: 1 }))
      const [message] = await received
      expect(JSON.parse(message.toString()).result).toBe('subscription')
      const closed = once(ws, 'close')
      await server.close()
      expect((await closed)[0]).toBe(1001)
      expect(cancel).toHaveBeenCalledTimes(1)
    } finally {
      await server.close()
    }
  } finally {
    await occupied.close()
  }
})

it('executes notifications and replies only to calls with an ID on HTTP and WebSocket', async () => {
  const handle = vi.fn(async ({ method }: { method: string }) => {
    if (method === 'fail') throw new Error('expected error')
    return method
  })
  const server = await createServer(handle, 0, '127.0.0.1')
  const post = async (body: unknown) =>
    fetch(`http://${server.addr}`, {
      method: 'POST',
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    })
  const note = { jsonrpc: '2.0', method: 'note' }
  const failure = { jsonrpc: '2.0', method: 'fail' }
  const request = { jsonrpc: '2.0', id: 0, method: 'call' }
  const batch = [note, failure, request]
  const expected = [{ jsonrpc: '2.0', id: 0, result: 'call' }]
  try {
    expect((await (await post([])).json()).error).toBeDefined()
    expect(await (await post(note)).text()).toBe('')
    expect(await (await post([note, failure])).text()).toBe('')
    expect(await (await post(batch)).json()).toEqual(expected)

    const ws = new WebSocket(`ws://${server.addr}`)
    await once(ws, 'open')
    const received = once(ws, 'message')
    ws.send(JSON.stringify(batch))
    const [message] = await received
    expect(JSON.parse(message.toString())).toEqual(expected)
    expect(handle.mock.calls.map(([req]) => req.method)).toEqual([
      'note',
      'note',
      'fail',
      'note',
      'fail',
      'call',
      'note',
      'fail',
      'call',
    ])
  } finally {
    await server.close()
  }
})

it('finishes in-flight RPC work before releasing the server', async () => {
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const server = await createServer(
    async () => {
      started.resolve()
      await finish.promise
    },
    0,
    '127.0.0.1',
  )
  try {
    const ws = new WebSocket(`ws://${server.addr}`)
    await once(ws, 'open')
    ws.send(JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'read' }))
    await started.promise
    const closed = once(ws, 'close')
    const released = vi.fn()
    const shuttingDown = server.close().then(released)
    await closed
    expect(released).not.toHaveBeenCalled()
    finish.resolve()
    await shuttingDown
    expect(released).toHaveBeenCalledOnce()
  } finally {
    finish.resolve()
    await server.close()
  }
})

it('sends the batch response before notifications from its new subscriptions', async () => {
  const finish = Promise.withResolvers<void>()
  const subscribed = Promise.withResolvers<void>()
  const server = await createServer(
    async ({ method }, manager) => {
      if (method === 'subscribe') {
        manager.subscribe('head', 'sub')('first')
        subscribed.resolve()
        return 'sub'
      }
      await finish.promise
      return 'done'
    },
    0,
    '127.0.0.1',
  )
  try {
    const ws = new WebSocket(`ws://${server.addr}`)
    await once(ws, 'open')
    const received = Promise.withResolvers<void>()
    const frames: unknown[] = []
    ws.on('message', (frame) => {
      frames.push(JSON.parse(frame.toString()))
      if (frames.length === 2) received.resolve()
    })
    ws.send(
      JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'subscribe' },
        { jsonrpc: '2.0', id: 2, method: 'read' },
      ]),
    )
    await subscribed.promise
    finish.resolve()
    await received.promise
    expect(frames).toEqual([
      [
        { jsonrpc: '2.0', id: 1, result: 'sub' },
        { jsonrpc: '2.0', id: 2, result: 'done' },
      ],
      { jsonrpc: '2.0', method: 'head', params: { result: 'first', subscription: 'sub' } },
    ])
  } finally {
    finish.resolve()
    await server.close()
  }
})
