// Server-side checkout rules. The browser only says WHAT it wants (campaign, product,
// variant, quantity); every amount charged is computed here from Hoplix catalogue data.
// Keep this module free of imports: it is shared by client components (MixMatch) and
// API routes, and it is unit-tested with `node --test` (see checkout.test.mjs).

/** MixMatch bundle discount (cap + top + bottom). */
export const BUNDLE_DISCOUNT = 0.1;

/** Campaigns offered in each MixMatch slot. */
export const MIXMATCH_SLOT_CAMPAIGNS: Record<'cap' | 'top' | 'bottom', readonly string[]> = {
  cap: ['00576615'],
  top: ['00576556', '00576559', '00576585'],
  bottom: ['00576610'],
};

/** Store policy: free shipping and VAT-inclusive prices, so no extra lines are charged. */
export const SHIPPING_CENTS = 0;

export const MAX_QUANTITY_PER_ITEM = 20;
export const MAX_CART_ITEMS = 20;

/** Hosts allowed for product images shown on the Stripe page (same as next.config.ts). */
const ALLOWED_IMAGE_HOSTS = new Set(['api.hoplix.com', 'd29gv5mnjp8nf8.cloudfront.net']);

/** Hoplix campaign ids: numeric ("00576615") or the campaign URL slug (see app/api/campaigns/list). */
const CAMPAIGN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PRODUCT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const VARIANT_RE = /^[\p{L}\p{N} ./-]{1,30}$/u;

/** Stripe metadata: at most 50 keys, each value at most 500 characters. */
const METADATA_VALUE_LIMIT = 500;
const METADATA_ITEM_KEYS = 20;

export class CheckoutError extends Error {}

export function isValidCampaignId(value: unknown): value is string {
  return typeof value === 'string' && CAMPAIGN_ID_RE.test(value);
}

export interface CartRequestItem {
  campaignId: string;
  productId: string;
  quantity: number;
  size: string;
  color: string;
  image?: string;
  /** Item was added as part of a MixMatch bundle (cart id ends with "_mixmatch"). */
  bundle: boolean;
}

export interface CatalogProduct {
  'product-id': string;
  'product-name'?: string;
  'product-price': number | string;
}

/** campaignId -> products of that campaign, as returned by Hoplix info-campaign. */
export type Catalog = Map<string, CatalogProduct[]>;

export interface PricedLine {
  name: string;
  image?: string;
  unitAmountCents: number;
  quantity: number;
}

export interface OrderItem {
  productId: string;
  campaignId: string;
  color: string;
  size: string;
  quantity: number;
  /** Catalogue unit price in euros (any bundle discount is in discountSummary). */
  price: number;
}

export interface PricedCart {
  lines: PricedLine[];
  orderItems: OrderItem[];
  totalCents: number;
  discountSummary: string;
}

/** Hoplix CDN URLs embed the campaign id: /showimaged/Front/{campaignId}/{slug}/ */
function campaignFromImage(image: unknown): string {
  if (typeof image !== 'string') return '';
  const match = image.match(/showimaged\/Front\/(\d+)\//);
  return match ? match[1] : '';
}

function cleanVariant(value: unknown, fallback: string, label: string): string {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value).trim();
  if (!VARIANT_RE.test(text)) throw new CheckoutError(`Valore non valido per ${label}.`);
  return text;
}

function safeImage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ALLOWED_IMAGE_HOSTS.has(url.hostname) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Validates the untrusted `items` array sent by the cart. Prices sent by the client are ignored. */
export function parseCartItems(raw: unknown): CartRequestItem[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new CheckoutError('Il carrello è vuoto.');
  if (raw.length > MAX_CART_ITEMS) throw new CheckoutError('Troppi prodotti nel carrello.');

  return raw.map((entry) => {
    if (typeof entry !== 'object' || entry === null) throw new CheckoutError('Prodotto non valido.');
    const item = entry as Record<string, unknown>;

    // Stale carts (saved in localStorage before campaignId existed) can recover it from the image URL.
    const campaignId = item.campaignId ? String(item.campaignId) : campaignFromImage(item.image);
    if (!isValidCampaignId(campaignId)) {
      throw new CheckoutError('Impossibile determinare la campagna di un prodotto. Rimuovilo dal carrello e aggiungilo di nuovo.');
    }
    const productId = String(item.productId ?? '');
    if (!PRODUCT_ID_RE.test(productId)) throw new CheckoutError('Prodotto non valido.');

    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_ITEM) {
      throw new CheckoutError(`La quantità deve essere tra 1 e ${MAX_QUANTITY_PER_ITEM}.`);
    }

    return {
      campaignId,
      productId,
      quantity,
      size: cleanVariant(item.size, 'M', 'taglia'),
      color: cleanVariant(item.color, 'black', 'colore'),
      image: safeImage(item.image),
      bundle: isBundleCartId(item.id),
    };
  });
}

function slotOf(campaignId: string | undefined): 'cap' | 'top' | 'bottom' | null {
  if (!campaignId) return null;
  for (const slot of ['cap', 'top', 'bottom'] as const) {
    if (MIXMATCH_SLOT_CAMPAIGNS[slot].includes(campaignId)) return slot;
  }
  return null;
}

/** Cart ids of items added through the MixMatch bundle end with this suffix. */
export function isBundleCartId(id: unknown): boolean {
  return typeof id === 'string' && id.endsWith('_mixmatch');
}

/**
 * How many units of each item get the MixMatch discount. Only complete bundles count
 * (one cap + one top + one bottom, all added as a bundle); extra units pay full price.
 * Shared by the server (what is charged) and the cart page (what is shown).
 */
export function bundleDiscountedUnits(
  items: ReadonlyArray<{ campaignId?: string; quantity: number; bundle: boolean }>,
): number[] {
  const units = { cap: 0, top: 0, bottom: 0 };
  for (const item of items) {
    const slot = item.bundle ? slotOf(item.campaignId) : null;
    if (slot) units[slot] += item.quantity;
  }
  const complete = Math.min(units.cap, units.top, units.bottom);
  const remaining = { cap: complete, top: complete, bottom: complete };
  return items.map((item) => {
    const slot = item.bundle ? slotOf(item.campaignId) : null;
    if (!slot) return 0;
    const discounted = Math.min(item.quantity, remaining[slot]);
    remaining[slot] -= discounted;
    return discounted;
  });
}

/** Bundle unit price in cents, rounded like the MixMatch component shows it. */
export function bundleUnitCents(fullCents: number): number {
  return Math.round((fullCents / 100) * (1 - BUNDLE_DISCOUNT) * 100);
}

function unitPriceCents(product: CatalogProduct): number {
  // parseFloat, like every product component, so the charge matches the price shown.
  const euros = parseFloat(String(product['product-price']));
  if (!Number.isFinite(euros) || euros <= 0) throw new CheckoutError('Prezzo non disponibile per un prodotto.');
  return Math.round(euros * 100);
}

/**
 * Prices the cart from catalogue data only. The MixMatch discount applies to complete
 * bundles (one cap + one top + one bottom, all added as a bundle); extra bundle units
 * are charged at full price.
 */
export function priceCart(items: CartRequestItem[], catalog: Catalog, excludedCampaigns: readonly string[]): PricedCart {
  const resolved = items.map((item) => {
    if (excludedCampaigns.includes(item.campaignId)) throw new CheckoutError('Un prodotto non è più disponibile.');
    const product = catalog.get(item.campaignId)?.find((p) => String(p['product-id']) === item.productId);
    if (!product) throw new CheckoutError('Un prodotto non è più disponibile. Rimuovilo dal carrello e riprova.');
    return { item, product, fullCents: unitPriceCents(product) };
  });

  const discounted = bundleDiscountedUnits(items);
  const lines: PricedLine[] = [];
  const orderItems: OrderItem[] = [];
  let totalCents = 0;
  let savedCents = 0;

  resolved.forEach(({ item, product, fullCents }, index) => {
    const name = `${product['product-name'] || 'Prodotto'} — ${item.color} / ${item.size}`;
    const discountedUnits = discounted[index];
    const parts: Array<[number, number]> = [];
    if (discountedUnits > 0) {
      const discountedCents = bundleUnitCents(fullCents);
      parts.push([discountedCents, discountedUnits]);
      savedCents += (fullCents - discountedCents) * discountedUnits;
    }
    if (item.quantity - discountedUnits > 0) parts.push([fullCents, item.quantity - discountedUnits]);

    for (const [cents, quantity] of parts) {
      lines.push({ name, image: item.image, unitAmountCents: cents, quantity });
      totalCents += cents * quantity;
    }
    // One Hoplix line per cart item, even when Stripe shows discounted and full-price units apart.
    orderItems.push({
      productId: item.productId,
      campaignId: item.campaignId,
      color: item.color,
      size: item.size,
      quantity: item.quantity,
      price: fullCents / 100,
    });
  });

  const discountSummary = savedCents > 0
    ? `MixMatch Bundle -${Math.round(BUNDLE_DISCOUNT * 100)}% | Saved: €${(savedCents / 100).toFixed(2)}`
    : '';
  return { lines, orderItems, totalCents: totalCents + SHIPPING_CENTS, discountSummary };
}

/** Splits order items over metadata keys items_0, items_1, ... (each value <= 500 chars). */
export function encodeOrderItems(items: OrderItem[]): Record<string, string> {
  const result: Record<string, string> = {};
  let chunk: OrderItem[] = [];
  let index = 0;
  const flush = () => {
    if (chunk.length === 0) return;
    result[`items_${index++}`] = JSON.stringify(chunk);
    chunk = [];
  };
  for (const item of items) {
    if (JSON.stringify([item]).length > METADATA_VALUE_LIMIT) throw new CheckoutError('Dati del prodotto troppo lunghi.');
    if (JSON.stringify([...chunk, item]).length > METADATA_VALUE_LIMIT) flush();
    chunk.push(item);
  }
  flush();
  if (index > METADATA_ITEM_KEYS) throw new CheckoutError('Troppi prodotti nel carrello.');
  return result;
}

/** Reads order items written by encodeOrderItems, or by older sessions using a single "items" key. */
export function decodeOrderItems(metadata: Record<string, string> | null | undefined): OrderItem[] {
  if (!metadata) return [];
  if (metadata.items) return JSON.parse(metadata.items) as OrderItem[];
  const items: OrderItem[] = [];
  for (let index = 0; metadata[`items_${index}`] !== undefined; index++) {
    items.push(...(JSON.parse(metadata[`items_${index}`]) as OrderItem[]));
  }
  return items;
}

/** Countries offered by the cart form, mapped to the ISO codes Hoplix expects. */
export type HoplixOrderOutcome = 'created' | 'duplicate' | 'failed';

/** Hoplix's message when an order with the same order_reference already exists. */
const HOPLIX_DUPLICATE_ORDER = 'This order is already present in our systems';

/** Reads a /create-order answer. Only "created" and "duplicate" mean Hoplix has the order. */
export function hoplixOrderOutcome(response: unknown): HoplixOrderOutcome {
  if (typeof response !== 'object' || response === null) return 'failed';
  const { status, message } = response as { status?: unknown; message?: unknown };
  if (status === 200) return 'created';
  if (message === HOPLIX_DUPLICATE_ORDER) return 'duplicate';
  return 'failed';
}

export const COUNTRY_CODE_MAP: Record<string, string> = {
  Italy: 'IT',
  France: 'FR',
  Germany: 'DE',
  Spain: 'ES',
  'United Kingdom': 'GB',
  Netherlands: 'NL',
  Belgium: 'BE',
  Austria: 'AT',
  Switzerland: 'CH',
  Portugal: 'PT',
  'United States': 'US',
};

export interface CustomerInfo {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  postalCode: string;
  country: string;
}

const CUSTOMER_FIELD_MAX = 120;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Control characters and angle brackets have no place in a shipping label.
const UNSAFE_TEXT_RE = /[\u0000-\u001f\u007f<>]/;

function customerField(raw: Record<string, unknown>, key: keyof CustomerInfo, required: boolean): string {
  const value = raw[key];
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && text === '') throw new CheckoutError('Compila tutti i campi obbligatori.');
  if (text.length > CUSTOMER_FIELD_MAX || UNSAFE_TEXT_RE.test(text)) {
    throw new CheckoutError('Alcuni dati di spedizione non sono validi.');
  }
  return text;
}

/** Validates the untrusted customer block sent by the cart form. */
export function parseCustomer(raw: unknown): CustomerInfo {
  if (typeof raw !== 'object' || raw === null) throw new CheckoutError('Dati di spedizione mancanti.');
  const fields = raw as Record<string, unknown>;
  const customer: CustomerInfo = {
    firstName: customerField(fields, 'firstName', true),
    lastName: customerField(fields, 'lastName', true),
    email: customerField(fields, 'email', true),
    phone: customerField(fields, 'phone', false),
    address: customerField(fields, 'address', true),
    city: customerField(fields, 'city', true),
    postalCode: customerField(fields, 'postalCode', true),
    country: customerField(fields, 'country', false) || 'Italy',
  };
  if (!EMAIL_RE.test(customer.email)) throw new CheckoutError('Indirizzo email non valido.');
  if (!Object.hasOwn(COUNTRY_CODE_MAP, customer.country)) {
    throw new CheckoutError('Spediamo solo nei paesi elencati nel modulo.');
  }
  return customer;
}
