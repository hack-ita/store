'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useCartStore } from '@/lib/cartStore';
import { bundleDiscountedUnits, isBundleCartId } from '@/lib/checkout';

export default function CheckoutPage() {
  const cartItems = useCartStore((state) => state.items);
  const removeItem = useCartStore((state) => state.removeItem);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    postalCode: '',
    country: 'Italy',
    paymentMethod: 'card',
    saveInfo: false,
  });
  const [step, setStep] = useState(1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [addressWarning, setAddressWarning] = useState<string | null>(null);

  const ZIP_PATTERNS: Record<string, { pattern: RegExp; example: string }> = {
    Italy:          { pattern: /^\d{5}$/, example: '20121' },
    France:         { pattern: /^\d{5}$/, example: '75001' },
    Germany:        { pattern: /^\d{5}$/, example: '10115' },
    Spain:          { pattern: /^\d{5}$/, example: '28001' },
    'United Kingdom': { pattern: /^[A-Z]{1,2}\d{1,2}[A-Z]?\s?\d[A-Z]{2}$/i, example: 'SW1A 1AA' },
    Netherlands:    { pattern: /^\d{4}\s?[A-Z]{2}$/i, example: '1234 AB' },
    Belgium:        { pattern: /^\d{4}$/, example: '1000' },
    Austria:        { pattern: /^\d{4}$/, example: '1010' },
    Switzerland:    { pattern: /^\d{4}$/, example: '8001' },
    Portugal:       { pattern: /^\d{4}-\d{3}$/, example: '1000-001' },
    'United States': { pattern: /^\d{5}(-\d{4})?$/, example: '10001' },
  };

  function validateAddress(postalCode: string, country: string) {
    const rule = ZIP_PATTERNS[country];
    if (!rule || !postalCode) { setAddressWarning(null); return; }
    if (!rule.pattern.test(postalCode.trim())) {
      setAddressWarning(
        `Il CAP "${postalCode}" non sembra valido per ${country}. Formato atteso: ${rule.example}`
      );
    } else {
      setAddressWarning(null);
    }
  }

  // Same bundle rule the server charges: only complete MixMatch bundles keep the discount.
  const discountedUnits = bundleDiscountedUnits(
    cartItems.map((item) => ({
      campaignId: item.campaignId,
      quantity: item.quantity,
      bundle: isBundleCartId(item.id),
    })),
  );
  const lineTotals = cartItems.map((item, index) => {
    const fullPrice = item.originalPrice ?? item.price;
    const units = discountedUnits[index];
    return units * item.price + (item.quantity - units) * fullPrice;
  });
  const lineTotalById = new Map(cartItems.map((item, index) => [item.id, lineTotals[index]]));
  const subtotal = lineTotals.reduce((sum, value) => sum + value, 0);
  const totalSaved = cartItems.reduce(
    (sum, item, index) => sum + (item.originalPrice ?? item.price) * item.quantity - lineTotals[index],
    0,
  );
  const shipping = 0;
  const tax = 0;
  const total = subtotal + shipping + tax;

  // Collect unique discount notes for display (only discounts that actually apply)
  const discountNotes = [
    ...new Set(cartItems.filter((_, index) => discountedUnits[index] > 0).map(i => i.discountNote).filter(Boolean)),
  ] as string[];

  const handleQuantityUpdate = (id: string, newQuantity: number) => {
    if (newQuantity < 1) return;
    updateQuantity(id, newQuantity);
  };

  const handleRemoveItem = (id: string) => {
    removeItem(id);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const next = {
      ...formData,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value,
    };
    setFormData(next);
    if (name === 'postalCode' || name === 'country') {
      validateAddress(
        name === 'postalCode' ? value : next.postalCode,
        name === 'country' ? value : next.country,
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);

    try {
      // Create Stripe checkout session
      const response = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cartItems.map(item => ({
            id: item.id,
            productId: item.productId,
            name: item.name,
            price: item.price,
            quantity: item.quantity,
            image: item.image,
            size: item.size,
            color: item.color,
            campaignId: item.campaignId || '',
            discountNote: item.discountNote || '',
            originalPrice: item.originalPrice ?? item.price,
          })),
          discountSummary: discountNotes.length > 0
            ? discountNotes.join(', ') + ` | Saved: €${totalSaved.toFixed(2)}`
            : '',
          customer: {
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            phone: formData.phone,
            address: formData.address,
            city: formData.city,
            postalCode: formData.postalCode,
            country: formData.country,
          },
          shippingCost: shipping,
          tax: tax,
        }),
      });

      const data = await response.json();

      if (data.url) {
        // The cart is emptied on the success page: if the customer cancels on Stripe, it is still here.
        window.location.href = data.url;
      } else {
        console.error('Checkout API error:', data.error);
        throw new Error(data.error || 'No checkout URL received');
      }
    } catch (error: unknown) {
      console.error('Checkout error:', error);
      const message = error instanceof Error ? error.message : '';
      const msg = message && !message.includes('fetch')
        ? message
        : 'Si è verificato un errore. Riprova più tardi.';
      alert(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  if (cartItems.length === 0 && step === 1) {
    return (
      <main className="min-h-screen bg-light dark:bg-dark py-20 px-5 pt-40 bg-mask">
        <div className="max-w-4xl mx-auto text-center">
          <div className="text-6xl mb-6">🛒</div>
          <h1 className="text-3xl font-bold mb-4 text-dark dark:text-light">
            Il tuo carrello è vuoto
          </h1>
          <p className="text-dark/70 dark:text-light/70 mb-8">
            Aggiungi alcuni prodotti al carrello per continuare
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-8 py-3 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors"
          >
            ← Torna allo store
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-light dark:bg-dark pt-40 pb-12 px-5 bg-mask">
      <div className="max-w-7xl mx-auto">
        
        <div className="text-center mb-10">
          <h1 className="text-3xl lg:text-4xl font-bold text-dark dark:text-light mb-2">
            Checkout
          </h1>
          <p className="text-dark/70 dark:text-light/70">
            Completa il tuo ordine in pochi semplici passi
          </p>
        </div>

        <div className="flex justify-center mb-8">
          <div className="flex items-center gap-4">
            {[1, 2].map((s) => (
              <div key={s} className="flex items-center">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold ${
                    step >= s
                      ? 'bg-primary text-white'
                      : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                  }`}
                >
                  {s}
                </div>
                {s < 2 && (
                  <div
                    className={`w-16 h-0.5 mx-2 ${
                      step > s ? 'bg-primary' : 'bg-gray-200 dark:bg-gray-700'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          <div className="lg:col-span-2">
            {step === 1 ? (
              <div className="bg-white dark:bg-gray-900 rounded-2xl p-6 shadow-sm">
                <h2 className="text-xl font-bold mb-4 text-dark dark:text-light">
                  Rivedi il tuo ordine
                </h2>
                
                <div className="space-y-4">
                  {cartItems.map((item) => (
                    <div key={item.id} className="flex gap-4 py-4 border-b border-gray-200 dark:border-gray-700">
                      <div className="relative w-20 h-20 rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-800 shrink-0">
                        <Image
                          src={item.image}
                          alt={item.name}
                          fill
                          className="object-cover"
                        />
                      </div>
                      <div className="flex-1">
                        <Link
                          href={`/products/${item.slug || item.productId}${item.campaignId ? `?campaign=${item.campaignId}` : ''}`}
                          className="font-semibold text-dark dark:text-light hover:text-primary transition-colors"
                        >
                          {item.name}
                        </Link>
                        <div className="text-sm text-dark/60 dark:text-light/60 mt-1">
                          {item.size && `Taglia: ${item.size}`} 
                          {item.size && item.color && ' | '}
                          {item.color && `Colore: ${item.color}`}
                          {!item.size && !item.color && 'Prodotto standard'}
                        </div>
                        <div className="flex items-center justify-between mt-2">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleQuantityUpdate(item.id, item.quantity - 1)}
                              className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 hover:bg-primary/20 transition-colors"
                            >
                              -
                            </button>
                            <span className="w-8 text-center">{item.quantity}</span>
                            <button
                              onClick={() => handleQuantityUpdate(item.id, item.quantity + 1)}
                              className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 hover:bg-primary/20 transition-colors"
                            >
                              +
                            </button>
                          </div>
                          <div className="text-right">
                            <div className="font-semibold text-primary">
                              €{(lineTotalById.get(item.id) ?? item.price * item.quantity).toFixed(2)}
                            </div>
                            <button
                              onClick={() => handleRemoveItem(item.id)}
                              className="text-xs text-red-500 hover:text-red-600 mt-1"
                            >
                              Rimuovi
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  onClick={() => setStep(2)}
                  className="w-full mt-6 py-3 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors font-semibold"
                >
                  Procedi al pagamento →
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-900 rounded-2xl p-6 shadow-sm">
                <h2 className="text-xl font-bold mb-4 text-dark dark:text-light">
                  Dati di spedizione
                </h2>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      Nome
                    </label>
                    <input
                      type="text"
                      name="firstName"
                      required
                      value={formData.firstName}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      Cognome
                    </label>
                    <input
                      type="text"
                      name="lastName"
                      required
                      value={formData.lastName}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      Email
                    </label>
                    <input
                      type="email"
                      name="email"
                      required
                      value={formData.email}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      Telefono
                    </label>
                    <input
                      type="tel"
                      name="phone"
                      required
                      value={formData.phone}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      Indirizzo
                    </label>
                    <input
                      type="text"
                      name="address"
                      required
                      value={formData.address}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      Città
                    </label>
                    <input
                      type="text"
                      name="city"
                      required
                      value={formData.city}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      CAP
                    </label>
                    <input
                      type="text"
                      name="postalCode"
                      required
                      value={formData.postalCode}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium mb-1 text-dark dark:text-light">
                      Paese
                    </label>
                    <select
                      name="country"
                      value={formData.country}
                      onChange={handleInputChange}
                      className="w-full px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-dark dark:text-light focus:outline-none focus:border-primary"
                    >
                      <option value="Italy">Italia</option>
                      <option value="France">Francia</option>
                      <option value="Germany">Germania</option>
                      <option value="Spain">Spagna</option>
                      <option value="United Kingdom">Regno Unito</option>
                      <option value="Netherlands">Paesi Bassi</option>
                      <option value="Belgium">Belgio</option>
                      <option value="Austria">Austria</option>
                      <option value="Switzerland">Svizzera</option>
                      <option value="Portugal">Portogallo</option>
                      <option value="United States">Stati Uniti</option>
                    </select>
                  </div>
                </div>

                {addressWarning && (
                  <div className="mt-4 flex items-start gap-3 p-4 bg-primary/5 border border-primary/30 rounded-xl">
                    <span className="text-primary text-lg shrink-0">⚠️</span>
                    <div>
                      <p className="text-sm font-semibold text-primary">Verifica l&apos;indirizzo</p>
                      <p className="text-sm text-dark/70 dark:text-light/70 mt-0.5">{addressWarning}</p>
                      <p className="text-xs text-dark/50 dark:text-light/50 mt-1">Puoi procedere comunque, ma l&apos;ordine potrebbe essere rifiutato dal sistema di spedizione.</p>
                    </div>
                  </div>
                )}

                <div className="flex gap-4 mt-6">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="px-6 py-2 rounded-lg border border-gray-300 dark:border-gray-700 text-dark dark:text-light hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  >
                    ← Indietro
                  </button>
                  <button
                    type="submit"
                    disabled={isProcessing}
                    className={`flex-1 py-3 rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      addressWarning
                        ? 'bg-primary hover:bg-primary/80 text-white'
                        : 'bg-primary hover:bg-primary/90 text-white'
                    }`}
                  >
                    {isProcessing
                      ? 'Elaborazione...'
                      : addressWarning
                      ? `Indirizzo non verificato — procedi comunque €${total.toFixed(2)}`
                      : `Procedi al pagamento €${total.toFixed(2)}`}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="lg:col-span-1">
            <div className="bg-white dark:bg-gray-900 rounded-2xl p-6 shadow-sm sticky top-28">
              <h2 className="text-xl font-bold mb-4 text-dark dark:text-light">
                Riepilogo ordine
              </h2>
              
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span className="text-dark/70 dark:text-light/70">Subtotale</span>
                  <span className="font-medium">€{subtotal.toFixed(2)}</span>
                </div>
                {discountNotes.map(note => (
                  <div key={note} className="flex justify-between text-primary">
                    <span className="text-sm">🏷 {note}</span>
                    <span className="text-sm font-medium">-€{totalSaved.toFixed(2)}</span>
                  </div>
                ))}
                <div className="flex justify-between">
                  <span className="text-dark/70 dark:text-light/70">Spedizione</span>
                  <span className="font-medium">Gratuita</span>
                </div>  
                <div className="flex justify-between">
                  <span className="text-dark/70 dark:text-light/70">IVA (22%)</span>
                  <span className="font-medium">€0.00</span>
                </div>
                <div className="border-t border-gray-200 dark:border-gray-700 pt-3 mt-3">
                  <div className="flex justify-between text-lg font-bold">
                    <span>Totale</span>
                    <span className="text-primary">€{total.toFixed(2)}</span>
                  </div>
                  {totalSaved > 0 && (
                    <p className="text-xs text-primary text-right mt-1">
                      Hai risparmiato €{totalSaved.toFixed(2)} con gli sconti applicati
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-6 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                <p className="text-sm text-dark/60 dark:text-light/60 text-center">
                  🚚 Spedizione gratuita
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}