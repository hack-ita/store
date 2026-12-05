import Stripe from 'stripe';

let client: Stripe | null = null;

/**
 * The Stripe client, created on first use. stripe-node 23 throws without a key, and a
 * module-level client would make `next build` depend on the secret key.
 */
export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error('STRIPE_SECRET_KEY is not set');
  }
  client ??= new Stripe(key);
  return client;
}
