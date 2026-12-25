import assert from 'node:assert/strict';
import { foldOpenCodeConsole, readOpenCodeGoConsole } from '../lib/opencode-console.js';

const STATUS = {
	product: 'go',
	access: {
		startsAt: '2026-12-09T03:49:02.000Z',
		endsAt: '2027-01-09T03:49:02.000Z',
		meters: {
			fiveHour: { startsAt: '2026-12-25T00:00:00.000Z', resetsAt: '2026-12-25T05:00:00.000Z', limitMicroCents: '1400000000', usedMicroCents: '4641693' },
			week: { startsAt: '2026-12-23T05:22:57.000Z', resetsAt: '2026-12-30T05:22:57.000Z', limitMicroCents: '3500000000', usedMicroCents: '11539925' },
			month: { resetsAt: '2027-01-09T03:49:02.000Z', limitMicroCents: '7000000000', usedMicroCents: '3296000000' },
		},
	},
};
const USAGE = {
	items: [
		{ provider: 'opencode-go', totalRequests: '9000' },
		{ provider: 'opencode-go', totalRequests: '879' },
		{ provider: 'opencode', totalRequests: '500' },
	],
};

const folded = foldOpenCodeConsole(STATUS, USAGE);
assert.equal(folded.plan, 'GO');
assert.equal(folded.summary.used, 32.96);
assert.equal(folded.summary.cap, 70);
assert.equal(folded.summary.requests, 9879, 'only opencode-go requests are counted');

assert.equal(foldOpenCodeConsole({ ...STATUS, product: 'go-plus' }, USAGE).plan, 'GO Plus');
assert.equal(foldOpenCodeConsole({ ...STATUS, product: 'go-teams' }, USAGE).plan, 'GO Teams');
assert.equal(foldOpenCodeConsole({ ...STATUS, access: null }, USAGE), null, 'ended subscription has no allowance');
assert.equal(foldOpenCodeConsole({ ...STATUS, access: { ...STATUS.access, meters: {} } }, USAGE), null);
assert.equal(foldOpenCodeConsole(null, USAGE), null);

const noUsage = foldOpenCodeConsole(STATUS, null);
assert.equal(noUsage.summary.used, 32.96);
assert.equal('requests' in noUsage.summary, false, 'request count is optional');

const onlyOther = foldOpenCodeConsole(STATUS, { items: [{ provider: 'opencode', totalRequests: '5' }] });
assert.equal(onlyOther.summary.requests, 0);

// Network path: URLs, bearer header and date range.
const originalFetch = globalThis.fetch;
const calls = [];
try {
	globalThis.fetch = async (url, init) => {
		calls.push({ url: String(url), auth: init?.headers?.authorization });
		if (String(url).endsWith('/api/go/status')) return new Response(JSON.stringify(STATUS), { status: 200 });
		if (String(url).includes('/api/usage/models')) return new Response(JSON.stringify(USAGE), { status: 200 });
		return new Response('not found', { status: 404 });
	};
	const live = await readOpenCodeGoConsole('https://opencode.ai/zen/go', 'oc_sk_test', new Date('2026-12-25T12:00:00.000Z'));
	assert.equal(live.plan, 'GO');
	assert.equal(live.summary.used, 32.96);
	assert.equal(live.summary.cap, 70);
	assert.equal(live.summary.requests, 9879);
	assert.equal(calls[0].url, 'https://opencode.ai/console/api/go/status');
	assert.equal(calls[0].auth, 'Bearer oc_sk_test');
	assert.equal(calls[1].url, 'https://opencode.ai/console/api/usage/models?from=2026-12-09&to=2026-12-25');

	// Ended subscription: one call, no usage request, null result.
	calls.length = 0;
	globalThis.fetch = async (url) => {
		calls.push({ url: String(url) });
		return new Response(JSON.stringify({ product: 'go', access: null }), { status: 200 });
	};
	assert.equal(await readOpenCodeGoConsole('https://opencode.ai/zen/go', 'oc_sk_test'), null);
	assert.equal(calls.length, 1);

	// Console failure is non-fatal.
	globalThis.fetch = async () => { throw new Error('offline'); };
	assert.equal(await readOpenCodeGoConsole('https://opencode.ai/zen/go', 'oc_sk_test'), null);
} finally {
	globalThis.fetch = originalFetch;
}

console.log('opencode-console-test: PASS');
