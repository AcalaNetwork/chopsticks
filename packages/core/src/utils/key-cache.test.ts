import { describe, expect, it } from 'vitest'
import KeyCache from './key-cache.js'

describe('key cache', () => {
  it('links overlapping pages and preserves gaps until they are fetched', async () => {
    const cache = new KeyCache(4)
    cache.feed(['0xaa01', '0xaa02', '0xaa03'])
    cache.feed(['0xaa04', '0xaa05'])
    expect(await cache.next('0xaa02')).toBe('0xaa03')
    expect(await cache.next('0xaa03')).toBeUndefined()
    expect(await cache.next('0xaa05')).toBeUndefined()

    cache.feed(['0xaa02', '0xaa03', '0xaa04'])
    cache.feed(['0xaa03', '0xaa04'])
    expect(await cache.next('0xaa01')).toBe('0xaa02')
    expect(await cache.next('0xaa03')).toBe('0xaa04')
    expect(await cache.next('0xaa04')).toBe('0xaa05')
  })

  it('keeps successors within a prefix and only returns keys after the cursor', async () => {
    const cache = new KeyCache(4)
    cache.feed(['0xaa'])
    expect(await cache.next('0xaa')).toBeUndefined()

    cache.feed(['0x', '0xaa', '0xaa01', '0xbb01', '0xbb02'])
    expect(await cache.next('0x')).toBeUndefined()
    expect(await cache.next('0xaa')).toBe('0xaa01')
    expect(await cache.next('0xaa01')).toBeUndefined()
    expect(await cache.next('0xbb01')).toBe('0xbb02')
  })
})
