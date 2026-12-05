'use client';

import { useEffect } from 'react';
import { useCartStore } from '@/lib/cartStore';
import { useWishlistStore } from '@/lib/wishlistStore';
import { useRatingStore } from '@/lib/ratingStore';

/**
 * Loads the cart, wishlist and ratings saved in localStorage once the page is running in
 * the browser. The stores use `skipHydration`, so the first render matches the server HTML.
 * Rendered first in <body>: its effect runs before the effects of the rest of the page.
 */
export default function StoreHydration() {
  useEffect(() => {
    void useCartStore.persist.rehydrate();
    void useWishlistStore.persist.rehydrate();
    void useRatingStore.persist.rehydrate();
  }, []);
  return null;
}
