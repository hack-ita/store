import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { getStripe } from '@/lib/stripe';
import { COUNTRY_CODE_MAP, decodeOrderItems, hoplixOrderOutcome, type HoplixOrderOutcome, type OrderItem } from '@/lib/checkout';

// In-process deduplication: prevents double-processing if two webhook endpoints
// (e.g. Stripe CLI + a registered Dashboard endpoint) fire for the same session.
// Hoplix also rejects a second order with the same order_reference.
const processedSessions = new Set<string>();

/** Stays well under the function time limit, so a slow Hoplix still gets a 500 and a Stripe retry. */
const HOPLIX_ORDER_TIMEOUT_MS = 20_000;

export async function POST(request: NextRequest) {
  const body = await request.text();
  const sig = request.headers.get('stripe-signature');
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!sig || !webhookSecret) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  const stripe = getStripe();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  if (event.type !== 'checkout.session.completed') {
    return NextResponse.json({ received: true });
  }

  const session = event.data.object as Stripe.Checkout.Session;

  // Only paid sessions become Hoplix orders (the wallet pays Hoplix immediately).
  if (session.payment_status !== 'paid') {
    console.warn(`Session ${session.id} completed with payment_status "${session.payment_status}": no order created`);
    return NextResponse.json({ received: true });
  }

  if (processedSessions.has(session.id)) {
    console.warn(`Duplicate webhook for session ${session.id}: already processed, skipping`);
    return NextResponse.json({ received: true });
  }
  processedSessions.add(session.id);

  let items: OrderItem[] = [];
  try {
    items = decodeOrderItems(session.metadata);
  } catch (e) {
    console.error(`Session ${session.id}: cannot parse items metadata:`, e instanceof Error ? e.message : e);
  }

  if (items.length === 0) {
    console.error(`Session ${session.id}: no items in metadata`);
    return NextResponse.json({ error: 'No items found' }, { status: 400 });
  }

  // Every item must have a campaignId: the checkout route already guarantees it.
  if (items.some((item) => !item.campaignId)) {
    console.error(`Session ${session.id}: item(s) missing campaignId, Hoplix order not created`);
    return NextResponse.json({ received: true });
  }

  // Build a short, safe order reference (Hoplix has an undocumented limit).
  // Format: "CS-{last10} [MixMatch Bundle -10%]" or just "CS-{last10}"
  const sessionShort = session.id.slice(-10);
  const discountSummary = session.metadata?.discountSummary || '';
  const discountTag = discountSummary ? ` [${discountSummary.split('|')[0].trim()}]` : '';
  const orderReference = `CS-${sessionShort}${discountTag}`;

  const countryCode = COUNTRY_CODE_MAP[session.metadata?.customerCountry || ''] || 'IT';

  const order = {
    products: items.map((item) => ({
      'campaign-id': item.campaignId,
      'product-id': item.productId,
      'product-color': item.color?.toLowerCase() || 'black',
      'product-size': item.size || 'M',
      quantity: item.quantity,
    })),
    'shipping-mode': 'economy',
    'payment-method': 'wallet',
    'client-email': session.customer_email || '',
    order_reference: orderReference,
    'shipping-info': {
      name: session.metadata?.customerFirstName || '',
      surname: session.metadata?.customerLastName || '',
      address: session.metadata?.customerAddress || '',
      'zip-code': session.metadata?.customerPostalCode || '',
      city: session.metadata?.customerCity || '',
      province: session.metadata?.customerCity || '',
      'country-code': countryCode,
    },
  };

  // Never log the Hoplix credentials or the customer's address: only what identifies the order.
  const productsForLog = JSON.stringify(order.products);
  console.log(`Creating Hoplix order ${orderReference} (${countryCode}): ${productsForLog}`);

  let outcome: HoplixOrderOutcome = 'failed';
  try {
    const hoplixResponse = await fetch('https://api.hoplix.com/v1/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api: process.env.HOPLIX_API_KEY,
        secret: process.env.HOPLIX_API_SECRET,
        order,
      }),
      signal: AbortSignal.timeout(HOPLIX_ORDER_TIMEOUT_MS),
    });

    const responseData = await hoplixResponse.json();
    outcome = hoplixOrderOutcome(responseData);

    if (outcome === 'created') {
      console.log(
        `Hoplix order created for ${orderReference}: order-id ${responseData['order-id']}, total ${responseData.total}, shipping ${responseData['shipping-cost']}`,
      );
    } else if (outcome === 'duplicate') {
      // Stripe can retry webhooks: Hoplix already has this order.
      console.warn(`Order already exists in Hoplix (duplicate webhook): ${orderReference}`);
    } else {
      console.error(
        `Hoplix order creation FAILED for ${orderReference}: status ${responseData?.status}, message ${responseData?.message}, products ${productsForLog}`,
      );
    }
  } catch (error) {
    console.error(`Hoplix network error for ${orderReference}:`, error instanceof Error ? error.message : error);
  }

  if (outcome === 'failed') {
    // The customer has paid: answer 500 so Stripe retries later (for up to 3 days). The fixed
    // order_reference makes Hoplix refuse a second copy if this attempt did create the order.
    processedSessions.delete(session.id);
    return NextResponse.json({ error: 'Hoplix order not created yet' }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
