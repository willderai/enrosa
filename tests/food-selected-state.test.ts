// Proves food preparation needs a selected store and verified item options, and never adds to cart.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { researchDoorDash } from '../src/browser/doordash';

test('food preparation requires selected store proof and verified modifier state without adding to cart', async t => {
  for (const [key, value] of Object.entries({ SURFSKY_API_KEY: 'synthetic-provider', SURFSKY_API_BASE_URL: 'https://food.synthetic.surfsky.io' })) {
    const previous = process.env[key]; process.env[key] = value; t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  t.mock.method(globalThis, 'fetch', async (resource: string | URL | Request) => {
    const url = new URL(resource instanceof Request ? resource.url : resource); assert.equal(url.hostname, 'food.synthetic.surfsky.io');
    if (url.pathname === '/profiles') return Response.json([{ uuid: 'synthetic-profile', title: 'worker-food', status: 'stopped' }]);
    if (url.pathname.endsWith('/start')) return Response.json({ success: true, internal_uuid: 'synthetic-session', ws_url: 'wss://food.synthetic.surfsky.io/cdp' });
    assert.ok(url.pathname.endsWith('/stop')); return Response.json({ success: true });
  });
  const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true }); t.after(() => browser.close());
  for (const variant of ['no-finder', 'wrong-address', 'valid', 'autocomplete', 'responsive-category', 'native-select', 'linked-label'] as const) await t.test(variant, async () => {
    const context = await browser.newContext(); let cartClicks = 0;
    const html = `<!doctype html><body>${variant === 'no-finder' ? '<div>Example Tea Shop Main Street</div>' : `<input placeholder="Search by city, state, or ZIP">${variant === 'autocomplete' ? `<button onclick="document.querySelector('#store-result').hidden=false;this.remove()">123 Example Street, Springfield, Example State, USA</button>` : ''}<label id="store-result" ${variant === 'autocomplete' ? 'hidden' : ''}><input type="radio" name="store"><span>Example Tea Shop Main Street</span><span>${variant === 'wrong-address' ? '999 Other St' : '456 Sample Ave, Springfield, EX 00000'}</span></label><button>Confirm location</button>`}${variant === 'responsive-category' ? `<button style="position:fixed;left:-3000px">Build Your Drink</button><button onclick="document.querySelector('#classic').hidden=false">Build Your Drink</button>` : ''}<button id="classic" ${variant === 'responsive-category' ? 'hidden' : ''}>Classic Black</button>${variant === 'native-select' ? '<select><option value="">Select one</option><option value="iced">16oz ICED</option></select>' : ''}${(variant === 'native-select' ? ['Boba', 'Organic Half + Half (Clover)', '50% (recommended)'] : ['16oz ICED', 'Boba', 'Organic Half + Half (Clover)', '50% (recommended)']).map((label, index) => variant === 'linked-label' ? `<input id="modifier${index}" type="checkbox"><label for="modifier${index}"> \n ${label} \n </label>` : `<label><input type="checkbox" name="modifier${index}"><span>${label}</span></label>`).join('')}<button onclick="window.canaryAdd()">Add to order $6.60</button></body>`;
    t.mock.method(chromium, 'connectOverCDP', async () => ({ contexts: () => [{ newPage: async () => {
      const page = await context.newPage(); await page.exposeFunction('canaryAdd', () => { cartClicks++; });
      await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: html }));
      return page;
    } }], close: async () => {} }));
    const result = await researchDoorDash({ task_id: 'synthetic-food', lane: 'food', requirements: { query: 'boba milk tea', fulfillment: 'pickup', location: '123 Example Street, Springfield', quantity: 1 }, deadline: '2026-10-04', budget_minor: 1000, attempt_key: `synthetic-${variant}`, timeout_ms: 30000 });
    assert.equal(result.cleanup, 'confirmed'); assert.equal(cartClicks, 0);
    if (variant === 'valid' || variant === 'autocomplete' || variant === 'responsive-category' || variant === 'native-select' || variant === 'linked-label') { assert.equal(result.options.length, 1, result.blocker); assert.equal(result.options[0].amount_minor, 660); assert.equal(result.blocker_code, 'checkout_handoff'); assert.match(result.blocker!, /not implemented/); }
    else { assert.equal(result.options.length, 0, 'Unverified store must not produce a quoted option'); assert.equal(result.blocker_code, 'merchant_changed'); assert.equal(result.evidence.some(e => /exact Example Tea Shop Main Street address and selected radio state/.test(e.detail)), false); }
    await context.close();
  });
});
