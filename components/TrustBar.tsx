// Reasons to buy that are true today. Customer reviews go here only once real ones exist (no invented reviews).
const points = [
  { title: 'Design originali', text: 'Grafiche create da HackITA: non le trovi altrove.' },
  { title: 'Stampa su ordinazione', text: 'Ogni capo viene prodotto quando lo ordini: niente magazzino, niente sprechi.' },
  { title: 'Pagamento sicuro', text: 'Paghi con carta su Stripe: i dati della carta non passano dal nostro sito.' },
  { title: 'Spedizione', text: 'In Italia, nel resto d’Europa e negli Stati Uniti.' },
];

export default function TrustBar() {
  return (
    <section aria-labelledby="trust-heading" className="px-5 py-12 bg-mask">
      <div className="max-w-7xl mx-auto">
        <h2 id="trust-heading" className="font-heading text-center text-[max(32px,min(48px,3.5vw))] font-bold text-dark dark:text-light">
          Perché <span className="text-primary">HackITA Shop</span>
        </h2>
        <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {points.map((point) => (
            <li key={point.title} className="rounded-md border border-primary/40 bg-dark/5 dark:bg-light/5 p-5">
              <h3 className="font-heading text-xl font-bold uppercase text-primary">{point.title}</h3>
              <p className="mt-2 text-dark/80 dark:text-light/80">{point.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
