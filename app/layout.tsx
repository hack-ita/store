import type { Metadata } from "next";
import { Oswald, Ubuntu } from "next/font/google";
import "./globals.css";
import Header from "@/components/Header";
import StoreHydration from "@/components/StoreHydration";
import Footer from "@/components/Footer";
import NavigationProgress from "@/components/NavigationProgress";

if (process.env.NODE_ENV === 'production') {
  const noop = () => {};
  console.log = noop;
  console.warn = noop;
  console.info = noop;
  console.debug = noop;
}

const oswald = Oswald({
  subsets: ['latin'],
  variable: '--font-oswald',
  display: 'swap',
});

const ubuntu = Ubuntu({
  weight: ['300', '400', '500', '700'],
  subsets: ['latin'],
  variable: '--font-ubuntu',
  display: 'swap',
});

export const metadata: Metadata = {
  title: "HackITA Shop - Merch ufficiale per hacker ed ethical hacker",
  description: "Il merch ufficiale di HackITA: t-shirt, felpe, canotte e quaderni con i design HackITA. Pagamento sicuro con Stripe, spedizione in Italia, Europa e Stati Uniti.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isProd = process.env.NODE_ENV === 'production';

  return (
    <html lang="it" className={`${oswald.variable} ${ubuntu.variable}`}>
      <head>
        <link rel="preconnect" href="https://d29gv5mnjp8nf8.cloudfront.net" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://d29gv5mnjp8nf8.cloudfront.net" />
        {isProd && (
          <script dangerouslySetInnerHTML={{
            __html: `(function(){var n=function(){};['log','warn','info','debug','group','groupEnd','groupCollapsed','time','timeEnd','timeLog','table','count','countReset','dir','dirxml','assert'].forEach(function(m){console[m]=n;});})();`
          }} />
        )}
      </head>
      <body className="antialiased bg-light text-dark dark:bg-dark dark:text-light flex flex-col">
        <StoreHydration />
        <NavigationProgress />
        <Header />
        <main>
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}