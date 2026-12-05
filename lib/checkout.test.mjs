// Unit tests for lib/checkout.ts. Run with `npm test` (Node >= 22.18 strips the TypeScript types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUNDLE_DISCOUNT,
  CheckoutError,
  MAX_CART_ITEMS,
  MIXMATCH_SLOT_CAMPAIGNS,
  bundleDiscountedUnits,
  bundleUnitCents,
  decodeOrderItems,
  encodeOrderItems,
  hoplixOrderOutcome,
  isValidCampaignId,
  parseCartItems,
  parseCustomer,
  priceCart,
} from './checkout.ts';

const CAP = MIXMATCH_SLOT_CAMPAIGNS.cap[0];
const TOP = MIXMATCH_SLOT_CAMPAIGNS.top[0];
const BOTTOM = MIXMATCH_SLOT_CAMPAIGNS.bottom[0];
const TEE = '00576621';

const catalog = new Map([
  [CAP, [{ 'product-id': 'cap1', 'product-name': 'Cap', 'product-price': '19.99' }]],
  [TOP, [{ 'product-id': 'top1', 'product-name': 'Hoodie', 'product-price': '49.90' }]],
  [BOTTOM, [{ 'product-id': 'bot1', 'product-name': 'Joggers', 'product-price': 39.5 }]],
  [TEE, [{ 'product-id': 'tee1', 'product-name': 'T-Shirt', 'product-price': '29.99' }]],
  ['00560566', [{ 'product-id': 'test1', 'product-name': 'Test', 'product-price': '1.00' }]],
]);
const EXCLUDED = ['00560566', '00542388'];

function cartItem(overrides = {}) {
  return { id: 'tee1_black_M', productId: 'tee1', campaignId: TEE, quantity: 1, size: 'M', color: 'Black', ...overrides };
}

function bundle(quantity = 1) {
  return [
    { id: 'cap1_black_M_mixmatch', productId: 'cap1', campaignId: CAP, quantity, size: 'M', color: 'Black' },
    { id: 'top1_black_L_mixmatch', productId: 'top1', campaignId: TOP, quantity, size: 'L', color: 'Black' },
    { id: 'bot1_black_L_mixmatch', productId: 'bot1', campaignId: BOTTOM, quantity, size: 'L', color: 'Black' },
  ];
}

const price = (raw) => priceCart(parseCartItems(raw), catalog, EXCLUDED);

test('client prices, shipping and names are ignored: the catalogue price is charged', () => {
  const priced = price([cartItem({ price: 0.01, name: 'FREE', quantity: 2 })]);
  assert.equal(priced.totalCents, 2 * 2999);
  assert.deepEqual(priced.lines.map((l) => [l.unitAmountCents, l.quantity]), [[2999, 2]]);
  assert.equal(priced.lines[0].name, 'T-Shirt — Black / M');
  assert.equal(priced.discountSummary, '');
});

test('product not in the campaign, unknown campaign or excluded campaign is refused', () => {
  assert.throws(() => price([cartItem({ productId: 'top1' })]), CheckoutError);
  assert.throws(() => price([cartItem({ campaignId: '00000001' })]), CheckoutError);
  assert.throws(() => price([cartItem({ campaignId: '00560566', productId: 'test1' })]), CheckoutError);
});

test('quantities must be whole numbers between 1 and the per-item limit', () => {
  for (const quantity of [0, -1, 1.5, 21, 'abc', null]) {
    assert.throws(() => parseCartItems([cartItem({ quantity })]), CheckoutError, `quantity ${quantity}`);
  }
  assert.equal(parseCartItems([cartItem({ quantity: '3' })])[0].quantity, 3);
});

test('cart size is bounded and an empty cart is refused', () => {
  assert.throws(() => parseCartItems([]), CheckoutError);
  assert.throws(() => parseCartItems('nope'), CheckoutError);
  const many = Array.from({ length: MAX_CART_ITEMS + 1 }, () => cartItem());
  assert.throws(() => parseCartItems(many), CheckoutError);
});

test('campaign ids that could change the Hoplix URL path are refused', () => {
  for (const id of ['..', '.', '../list-orders', 'a/b', 'a?x=1', '%2e%2e', '', 'x'.repeat(65)]) {
    assert.equal(isValidCampaignId(id), false, id);
    assert.throws(() => parseCartItems([cartItem({ campaignId: id, image: undefined })]), CheckoutError, id);
  }
  assert.equal(isValidCampaignId('00576615'), true);
  assert.equal(isValidCampaignId('hackita-felpa_2026'), true);
});

test('a stale cart item recovers its campaign id from the Hoplix image URL', () => {
  const image = `https://api.hoplix.com/showimaged/Front/${TEE}/tshirt/black/1/`;
  const [item] = parseCartItems([cartItem({ campaignId: '', image })]);
  assert.equal(item.campaignId, TEE);
  assert.equal(item.image, image);
});

test('images from other hosts or schemes are dropped', () => {
  for (const image of ['http://api.hoplix.com/x.png', 'https://evil.example/x.png', 'javascript:alert(1)', 42]) {
    assert.equal(parseCartItems([cartItem({ image })])[0].image, undefined, String(image));
  }
});

test('size and color must be plain text', () => {
  assert.throws(() => parseCartItems([cartItem({ color: '<script>' })]), CheckoutError);
  assert.throws(() => parseCartItems([cartItem({ size: 'M"}' })]), CheckoutError);
  const [defaults] = parseCartItems([cartItem({ size: '', color: undefined })]);
  assert.deepEqual([defaults.size, defaults.color], ['M', 'black']);
  assert.equal(parseCartItems([cartItem({ color: 'Heather Grey' })])[0].color, 'Heather Grey');
});

test('a complete MixMatch bundle gets the discount on every piece', () => {
  const priced = price(bundle());
  const expected = [1999, 4990, 3950].map(bundleUnitCents);
  assert.deepEqual(priced.lines.map((l) => l.unitAmountCents), expected);
  assert.equal(priced.totalCents, expected.reduce((a, b) => a + b, 0));
  assert.match(priced.discountSummary, /^MixMatch Bundle -10% \| Saved: €\d+\.\d\d$/);
});

test('an incomplete bundle pays full price', () => {
  const priced = price(bundle().slice(1));
  assert.equal(priced.totalCents, 4990 + 3950);
  assert.equal(priced.discountSummary, '');
});

test('the bundle flag only comes from the MixMatch cart id, not from the campaign alone', () => {
  const items = bundle().map((item) => ({ ...item, id: item.id.replace('_mixmatch', '') }));
  assert.equal(price(items).totalCents, 1999 + 4990 + 3950);
});

test('extra bundle units beyond complete bundles pay full price, in a separate Stripe line', () => {
  const items = bundle();
  items[1] = { ...items[1], quantity: 2 };
  const priced = price(items);
  const topLines = priced.lines.filter((l) => l.name.startsWith('Hoodie'));
  assert.deepEqual(topLines.map((l) => [l.unitAmountCents, l.quantity]), [[bundleUnitCents(4990), 1], [4990, 1]]);
  // Hoplix still receives one line per cart item.
  assert.equal(priced.orderItems.length, 3);
  assert.equal(priced.orderItems.find((o) => o.productId === 'top1').quantity, 2);
});

test('bundleDiscountedUnits never discounts more units than complete bundles', () => {
  // Deterministic pseudo-random carts: the discounted units per slot always equal the
  // number of complete bundles, and never exceed an item's quantity.
  let seed = 7;
  const rand = (n) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
  const campaigns = [CAP, TOP, BOTTOM, TEE];
  for (let run = 0; run < 500; run++) {
    const items = Array.from({ length: 1 + rand(6) }, () => ({
      campaignId: campaigns[rand(4)],
      quantity: 1 + rand(4),
      bundle: rand(3) > 0,
    }));
    const units = bundleDiscountedUnits(items);
    const perSlot = (ids) => items.reduce((sum, item, i) => sum + (ids.includes(item.campaignId) ? units[i] : 0), 0);
    const flagged = (ids) =>
      items.reduce((sum, item) => sum + (item.bundle && ids.includes(item.campaignId) ? item.quantity : 0), 0);
    const complete = Math.min(
      flagged(MIXMATCH_SLOT_CAMPAIGNS.cap),
      flagged(MIXMATCH_SLOT_CAMPAIGNS.top),
      flagged(MIXMATCH_SLOT_CAMPAIGNS.bottom),
    );
    items.forEach((item, i) => {
      assert.ok(units[i] >= 0 && units[i] <= item.quantity);
      if (!item.bundle || item.campaignId === TEE) assert.equal(units[i], 0);
    });
    assert.equal(perSlot(MIXMATCH_SLOT_CAMPAIGNS.cap), complete);
    assert.equal(perSlot(MIXMATCH_SLOT_CAMPAIGNS.top), complete);
    assert.equal(perSlot(MIXMATCH_SLOT_CAMPAIGNS.bottom), complete);
  }
});

test('server bundle price matches what the MixMatch component shows', () => {
  for (let cents = 100; cents <= 20000; cents++) {
    const euros = cents / 100;
    const shown = Math.round(euros * (1 - BUNDLE_DISCOUNT) * 100) / 100; // components/MixMatch.tsx
    assert.equal(bundleUnitCents(cents), Math.round(shown * 100), `price ${euros}`);
  }
});

test('order items survive the Stripe metadata round trip within the 500-character limit', () => {
  const items = Array.from({ length: MAX_CART_ITEMS }, (_, i) => ({
    productId: `product-${i}`,
    campaignId: '00576621',
    color: 'Heather Grey',
    size: 'XXL',
    quantity: 20,
    price: 129.99,
  }));
  const metadata = encodeOrderItems(items);
  for (const value of Object.values(metadata)) assert.ok(value.length <= 500);
  assert.deepEqual(decodeOrderItems(metadata), items);
});

test('sessions created before this change (single "items" key) still decode', () => {
  const legacy = [{ productId: 'tee1', campaignId: TEE, color: 'black', size: 'M', quantity: 1, price: 29.99 }];
  assert.deepEqual(decodeOrderItems({ items: JSON.stringify(legacy) }), legacy);
  assert.deepEqual(decodeOrderItems(null), []);
});

test('customer data is validated before it reaches Stripe and Hoplix', () => {
  const valid = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    phone: '',
    address: 'Via Roma 1',
    city: 'Milano',
    postalCode: '20121',
    country: 'Italy',
  };
  assert.deepEqual(parseCustomer({ ...valid, extra: 'ignored' }), valid);
  assert.throws(() => parseCustomer({ ...valid, email: 'not-an-email' }), CheckoutError);
  assert.throws(() => parseCustomer({ ...valid, country: 'Atlantis' }), CheckoutError);
  assert.throws(() => parseCustomer({ ...valid, country: 'constructor' }), CheckoutError);
  assert.throws(() => parseCustomer({ ...valid, address: 'Via Roma 1\nX' }), CheckoutError);
  assert.throws(() => parseCustomer({ ...valid, city: '' }), CheckoutError);
  assert.throws(() => parseCustomer({ ...valid, lastName: 'x'.repeat(121) }), CheckoutError);
  assert.throws(() => parseCustomer(null), CheckoutError);
});

test('only a created or already-present Hoplix order counts as done', () => {
  assert.equal(hoplixOrderOutcome({ status: 200, 'order-id': '123' }), 'created');
  assert.equal(hoplixOrderOutcome({ status: 201, message: 'This order is already present in our systems' }), 'duplicate');
  // Anything else must make the webhook fail, so Stripe retries and the paid order is not lost.
  assert.equal(hoplixOrderOutcome({ status: 201, message: 'Authentication required' }), 'failed');
  assert.equal(hoplixOrderOutcome({ status: 500 }), 'failed');
  assert.equal(hoplixOrderOutcome({ status: '200' }), 'failed');
  assert.equal(hoplixOrderOutcome(null), 'failed');
  assert.equal(hoplixOrderOutcome('error'), 'failed');
});
