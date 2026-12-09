// End-to-end check of the x-opencode-session injection: a stream opened for one
// Session must stamp the header on that call's gateway requests, and on nothing
// else.
import { strict as assert } from 'node:assert'
import { installFetchWrapper, installStreamBinding, wireStats } from '../lib/wire.js'

const seen = []
globalThis.fetch = async (input, init) => {
  seen.push({
    url: typeof input === 'string' ? input : String(input?.url ?? input),
    headers: init?.headers === undefined ? null : new Headers(init.headers),
  })
  return { ok: true, status: 200 }
}
installFetchWrapper()

const handlers = {}
installStreamBinding({ on: (name, handler) => { handlers[name] = handler } }, (provider) => (
  provider === 'opencode-go' ? 'https://gw.test/zen/go' : null
))

const stream = {
  async *[Symbol.asyncIterator]() {
    await fetch('https://gw.test/zen/go/v1/chat/completions', { method: 'POST' })
    await fetch('https://gw.test/zen/go/v1/models')
    yield 1
  },
}
const wrapped = handlers['llm/stream']({ sessionId: 'session-abc', provider: 'opencode-go' }, () => stream)
for await (const chunk of wrapped) assert.equal(chunk, 1)

assert.equal(seen.length, 2)
assert.equal(seen[0].headers.get('x-opencode-session'), 'session-abc', 'chat request stamped')
assert.equal(seen[1].headers.get('x-opencode-session'), 'session-abc', 'model list stamped')

// A provider whose base is unknown gets no context and therefore no header.
seen.length = 0
const otherStream = {
  async *[Symbol.asyncIterator]() {
    await fetch('https://other.test/v1/chat/completions', { method: 'POST' })
    yield 2
  },
}
const plain = handlers['llm/stream']({ sessionId: 'session-abc', provider: 'zai-coding-cn' }, () => otherStream)
for await (const chunk of plain) assert.equal(chunk, 2)
assert.equal(seen[0].headers?.get('x-opencode-session') ?? null, null, 'foreign provider untouched')

// A stream with no Session id is passed through unchanged.
const noId = handlers['llm/stream']({ provider: 'opencode-go' }, () => ({
  async *[Symbol.asyncIterator]() {
    await fetch('https://gw.test/zen/go/v1/chat/completions', { method: 'POST' })
    yield 3
  },
}))
seen.length = 0
for await (const chunk of noId) assert.equal(chunk, 3)
assert.equal(seen[0].headers?.get('x-opencode-session') ?? null, null, 'no Session id, no header')

// A caller that already set the header keeps its own value.
const preset = {
  async *[Symbol.asyncIterator]() {
    await fetch('https://gw.test/zen/go/v1/chat/completions', {
      method: 'POST',
      headers: { 'x-opencode-session': 'mine' },
    })
    yield 4
  },
}
const withPreset = handlers['llm/stream']({ sessionId: 'session-abc', provider: 'opencode-go' }, () => preset)
seen.length = 0
for await (const chunk of withPreset) assert.equal(chunk, 4)
assert.equal(seen[0].headers.get('x-opencode-session'), 'mine', 'existing header preserved')

const stats = wireStats()
assert.ok(stats.injected >= 2)
assert.ok(stats.streams >= 4)
assert.equal(stats.lastStream.provider, 'opencode-go')

console.log('wire-test: PASS')
