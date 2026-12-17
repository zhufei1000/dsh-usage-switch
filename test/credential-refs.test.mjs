// Command Code key discovery: the user's own credential name wins, never assumed.
import { strict as assert } from 'node:assert'
import {
  LEGACY_COMMAND_CODE_REFS,
  commandCodeRefsFromConfig,
  keyFromCredentialRecord,
  looksLikeCommandCodeRecord,
} from '../lib/credential-refs.js'

// The route provider's apiKeyEnv is whatever the user typed — not our default.
assert.deepEqual(
  commandCodeRefsFromConfig({
    'opencode-go': { apiKeyEnv: 'OPENCODE_GO_API_KEY' },
    commandcode: { apiKeyEnv: 'MY_GOAT_KEY' },
  }, ['commandcode']),
  ['MY_GOAT_KEY'],
  'follows the configured Command Code provider apiKeyEnv',
)

// Custom provider id: base URL or display name still identifies Command Code.
assert.deepEqual(
  commandCodeRefsFromConfig({
    'my-gateway': { apiKeyEnv: 'TEAM_TOKEN', baseURL: 'https://api.commandcode.ai/provider/v1' },
  }, ['commandcode']),
  ['TEAM_TOKEN'],
  'baseURL identifies the Command Code provider',
)
assert.deepEqual(
  commandCodeRefsFromConfig({
    'x': { apiKeyEnv: 'WHATEVER', displayName: 'Command Code (GOAT)' },
  }, []),
  ['WHATEVER'],
  'display name identifies the Command Code provider',
)

// Unknown provider, but the credential name itself says Command Code.
assert.deepEqual(
  commandCodeRefsFromConfig({
    openai: { apiKeyEnv: 'OPENAI_API_KEY' },
    mystery: { apiKeyEnv: 'COMMANDCODE_TOKEN' },
  }, []),
  ['COMMANDCODE_TOKEN'],
  'a Command-Code-looking apiKeyEnv is picked up last',
)

// Priority: route provider first, then identified providers, then name matches.
assert.deepEqual(
  commandCodeRefsFromConfig({
    other: { apiKeyEnv: 'MY_COMMAND_CODE' },
    gateway: { apiKeyEnv: 'GATEWAY_KEY', baseURL: 'https://api.commandcode.ai/provider/v1' },
    commandcode: { apiKeyEnv: 'PRIMARY_KEY' },
  }, ['commandcode']),
  ['PRIMARY_KEY', 'GATEWAY_KEY', 'MY_COMMAND_CODE'],
  'route provider first, deduplicated',
)

// Nothing to go on: empty list, and the plugin falls back to legacy names.
assert.deepEqual(commandCodeRefsFromConfig(undefined, ['commandcode']), [])
assert.deepEqual(commandCodeRefsFromConfig(null, []), [])
assert.ok(LEGACY_COMMAND_CODE_REFS.includes('COMMAND_CODE_API_KEY'), 'classic name still tried')
assert.ok(LEGACY_COMMAND_CODE_REFS.includes('CC_API_KEY'), 'common hand-picked names tried')

// Stored records: only Command-Code-named ones are ever tried.
assert.equal(looksLikeCommandCodeRecord('pi-ai/commandcode'), true)
assert.equal(looksLikeCommandCodeRecord('pi-ai/goat'), true)
assert.equal(looksLikeCommandCodeRecord('command-code/key'), true)
assert.equal(looksLikeCommandCodeRecord('pi-ai/openai'), false, 'a foreign provider record is never sent to Command Code')
assert.equal(looksLikeCommandCodeRecord('pi-ai/anthropic'), false)

// Record shape variants.
assert.equal(keyFromCredentialRecord({ kind: 'api-key', key: '  sk-test  ' }), 'sk-test')
assert.equal(keyFromCredentialRecord({ kind: 'api-key', env: {} }), null)
assert.equal(keyFromCredentialRecord({ kind: 'grant', payload: { type: 'api_key', key: 'sk-wrapped' } }), 'sk-wrapped')
assert.equal(keyFromCredentialRecord(undefined), null)

console.log('credential-refs-test: PASS')
