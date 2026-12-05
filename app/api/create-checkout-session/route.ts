import { NextRequest, NextResponse } from 'next/server';
import { config } from '@/lib/config';
import { hoplixService } from '@/lib/services/hoplixService';
import { getStripe } from '@/lib/stripe';
import {
  type Catalog,
  type CatalogProduct,
  CheckoutError,
  encodeOrderItems,
  parseCartItems,
  parseCustomer,
  priceCart,
} from '@/lib/checkout';

/** Loads the products of each campaign in the cart straight from Hoplix (never from the browser or a cache). */
async function loadCatalog(campaignIds: string[]): Promise<Catalog> {
  const catalog: Catalog = new Map();
  await Promise.all(
    [...new Set(campaignIds)].map(async (campaignId) => {
      const campaign = await hoplixService.getCampaign(campaignId, { fresh: true });
      const products = Array.isArray(campaign?.products) ? (campaign.products as CatalogProduct[]) : [];
      catalog.set(campaignId, products);
    }),
  );
  return catalog;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.HOPLIX_API_KEY;
  const apiSecret = process.env.HOPLIX_API_SECRET;
  if (!apiKey || !apiSecret || !process.env.NEXT_PUBLIC_APP_URL) {
    console.error('Checkout is not configured (Hoplix credentials or NEXT_PUBLIC_APP_URL missing)');
    return NextResponse.json({ error: 'Checkout non disponibile. Riprova più tardi.' }, { status: 500 });
  }
  hoplixService.initialize(apiKey, apiSecret);

  try {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Richiesta non valida.' }, { status: 400 });
    }

    // Only product identity, variant and quantity come from the browser. Prices, shipping,
    // tax and discounts sent by the client are ignored and recomputed here.
    const items = parseCartItems(body?.items);
    const customer = parseCustomer(body?.customer);
    const catalog = await loadCatalog(items.map((item) => item.campaignId));
    const priced = priceCart(items, catalog, config.excludedCampaigns);
    const itemsMetadata = encodeOrderItems(priced.orderItems);

    const session = await getStripe().checkout.sessions.create({
      // Card only (wallets such as Apple Pay and Google Pay are cards), as before Stripe API 2026-09-30.
      allowed_payment_method_types: ['card'],
      line_items: priced.lines.map((line) => ({
        price_data: {
          currency: 'eur',
          product_data: { name: line.name, images: line.image ? [line.image] : [] },
          unit_amount: line.unitAmountCents,
        },
        quantity: line.quantity,
      })),
      mode: 'payment',
      success_url: `${process.env.NEXT_PUBLIC_APP_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/cart`,
      customer_email: customer.email,
      metadata: {
        ...itemsMetadata,
        customerFirstName: customer.firstName,
        customerLastName: customer.lastName,
        customerPhone: customer.phone,
        customerAddress: customer.address,
        customerCity: customer.city,
        customerPostalCode: customer.postalCode,
        customerCountry: customer.country,
        discountSummary: priced.discountSummary,
      },
    });

    // No personal data in logs: session id, line count and amount are enough to trace an order.
    console.log(
      `Checkout session ${session.id} created: ${priced.orderItems.length} item(s), €${(priced.totalCents / 100).toFixed(2)}`,
    );
    return NextResponse.json({ sessionId: session.id, url: session.url });
  } catch (error) {
    if (error instanceof CheckoutError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Stripe checkout error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Failed to create checkout session' }, { status: 500 });
  }
}
