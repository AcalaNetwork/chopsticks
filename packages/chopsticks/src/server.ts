import { once } from 'node:events'
import http from 'node:http'
import { text } from 'node:stream/consumers'
import { ResponseError, type SubscriptionManager } from '@acala-network/chopsticks-core'
import { type AddressInfo, WebSocket, WebSocketServer } from 'ws'
import { z } from 'zod'

import { defaultLogger, truncate } from './logger.js'

const httpLogger = defaultLogger.child({ name: 'http' })
const wsLogger = defaultLogger.child({ name: 'ws' })

const singleRequest = z.object({
  id: z.optional(z.union([z.number().int(), z.string(), z.null()])),
  jsonrpc: z.literal('2.0'),
  method: z.string(),
  params: z.array(z.any()).default([]),
})

const batchRequest = z.array(singleRequest).min(1)

const requestSchema = z.union([singleRequest, batchRequest])

export type Handler = (
  data: { method: string; params: string[] },
  subscriptionManager: SubscriptionManager,
) => Promise<any>

const parseRequest = (request: string) => {
  try {
    return JSON.parse(request)
  } catch (_e) {
    return undefined
  }
}

type RpcRequest = z.infer<typeof singleRequest>

async function dispatch<T>(request: RpcRequest | RpcRequest[], handle: (request: RpcRequest) => Promise<T>) {
  const run = async (req: RpcRequest) => {
    const response = await handle(req)
    return req.id === undefined ? undefined : response
  }
  if (!Array.isArray(request)) return run(request)

  const responses = (await Promise.all(request.map(run))).filter((response) => response !== undefined)
  return responses.length ? responses : undefined
}

const respond = (res: http.ServerResponse, data?: string) => {
  res.writeHead(200, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': '*',
    'Content-Type': 'application/json',
  })
  res.end(data)
}

async function listen(server: http.Server, port: number, host?: string) {
  for (let i = 0; i < 10; i++) {
    const candidate = port ? port + i : 0
    wsLogger.debug({ port: candidate }, 'Try starting on port')
    try {
      await once(server.listen(candidate, host), 'listening')
      return server.address() as AddressInfo
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    }
  }
  throw new Error(`Failed to create WebsocketServer at port ${port}`)
}

export const createServer = async (handler: Handler, port: number, host?: string) => {
  let closing: Promise<void> | undefined
  const inFlight = new Set<Promise<unknown>>()
  const runHandler = async (request: RpcRequest, manager: SubscriptionManager) => {
    if (closing) throw new Error('RPC server is closing')
    const pending = handler(request, manager)
    inFlight.add(pending)
    try {
      return await pending
    } finally {
      inFlight.delete(pending)
    }
  }

  const emptySubscriptionManager = {
    subscribe: () => {
      throw new Error('Subscription is not supported')
    },
    unsubscribe: () => {
      throw new Error('Subscription is not supported')
    },
  }

  const safeHandleRequest = async (request: RpcRequest) => {
    try {
      const result = await runHandler(request, emptySubscriptionManager)
      return { id: request.id, jsonrpc: '2.0', result }
    } catch (err: any) {
      return {
        jsonrpc: '2.0',
        id: request.id,
        error: {
          message: err.message,
        },
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      return respond(res)
    }

    try {
      if (req.method !== 'POST') {
        throw new Error('Only POST method is supported')
      }
      const body = await text(req)
      const parsed = requestSchema.safeParse(parseRequest(body))

      if (!parsed.success) {
        httpLogger.error('Invalid request: %s', body)
        throw new Error(`Invalid request: ${body}`)
      }

      httpLogger.trace({ req: parsed.data }, 'Received request')

      const response = await dispatch(parsed.data, safeHandleRequest)
      respond(res, JSON.stringify(response))
    } catch (err: any) {
      respond(
        res,
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: {
            message: err.message,
          },
        }),
      )
    }
  })

  const addressInfo = await listen(server, port, host)
  const wss = new WebSocketServer({ server, maxPayload: 1024 * 1024 * 100 })

  wss.on('connection', (ws) => {
    wsLogger.debug('New connection')

    const send = (data: object) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data))
      }
    }

    const subscriptions = new Map<string, () => void>()
    const unsubscribe = (id: string) => {
      const cancel = subscriptions.get(id)
      subscriptions.delete(id)
      cancel?.()
    }

    const processRequest = async (req: RpcRequest, manager: SubscriptionManager) => {
      wsLogger.trace(
        {
          id: req.id,
          method: req.method,
        },
        'Received message',
      )

      try {
        const resp = await runHandler(req, manager)
        wsLogger.trace(
          {
            id: req.id,
            method: req.method,
            result: truncate(resp),
          },
          'Response for request',
        )
        return {
          id: req.id,
          jsonrpc: '2.0',
          result: resp ?? null,
        }
      } catch (e) {
        wsLogger.error({ err: e }, 'Error handling request')
        return {
          id: req.id,
          jsonrpc: '2.0',
          error: e instanceof ResponseError ? e : { code: -32603, message: `Internal ${e}` },
        }
      }
    }

    ws.once('close', () => {
      wsLogger.debug('Connection closed')
      for (const id of subscriptions.keys()) unsubscribe(id)
    })
    ws.on('error', (err) => {
      wsLogger.debug({ err }, 'Connection error')
      ws.terminate()
    })

    ws.on('message', async (message) => {
      const parsed = requestSchema.safeParse(parseRequest(message.toString()))
      if (!parsed.success) {
        wsLogger.error('Invalid request: %s', message)
        send({
          id: null,
          jsonrpc: '2.0',
          error: {
            code: -32600,
            message: 'Invalid JSON Request',
          },
        })
        return
      }

      // Only subscriptions created by this message wait for its (possibly batched) reply.
      let deferred: (() => void)[] | undefined = []
      const manager: SubscriptionManager = {
        unsubscribe,
        subscribe(method, id, onCancel = () => {}) {
          if (ws.readyState !== WebSocket.OPEN) {
            onCancel()
            throw new Error('Connection closed')
          }
          subscriptions.set(id, onCancel)
          return (result) => {
            const publish = () => {
              if (subscriptions.get(id) === onCancel) {
                wsLogger.trace({ method, id, data: truncate(result) }, 'Subscription notification')
                send({ jsonrpc: '2.0', method, params: { result, subscription: id } })
              }
            }
            if (deferred) deferred.push(publish)
            else publish()
          }
        },
      }
      const response = await dispatch(parsed.data, (req) => processRequest(req, manager))
      if (response !== undefined) send(response)
      const queued = deferred
      deferred = undefined
      for (const publish of queued) publish()
    })
  })

  return {
    addr: `${addressInfo.family === 'IPv6' ? `[${addressInfo.address}]` : addressInfo.address}:${addressInfo.port}`,
    port: addressInfo.port,
    close: () => {
      closing ??= (async () => {
        const httpClosed = new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()))
          server.closeAllConnections()
        })
        const webSocketsClosed = new Promise<void>((resolve, reject) => {
          wss.close((err) => (err ? reject(err) : resolve()))
          for (const ws of wss.clients) ws.close(1001, 'Server shutting down')
        })
        await Promise.all([httpClosed, webSocketsClosed])
        await Promise.allSettled(inFlight)
      })()
      return closing
    },
  }
}
