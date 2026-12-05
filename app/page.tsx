import { Suspense, lazy } from 'react';
import HeroSlider from '@/components/HeroSlider';
import TrustBar from '@/components/TrustBar';
import ProductSliderWrapper from '@/components/ProductSliderWrapper';
import CampaignSection from '@/components/CampaignSection';
import {
  ProductSliderSkeleton,
  CampaignSectionSkeleton,
  ProductCustomizerSkeleton,
  MixMatchSkeleton,
  AllProductsSkeleton,
} from '@/components/SectionSkeleton';

// Dynamically import heavy client components so they don't block initial render
const ProductCustomizer = lazy(() => import('@/components/ProductCustomizer'));
const MixMatch = lazy(() => import('@/components/MixMatch'));
const MasonryGrid = lazy(() => import('@/components/AllProducts'));

// Serve the home page from the CDN and rebuild it in the background at most every 5 minutes
// (same lifetime as the campaign cache in lib/services/hoplixService.ts).
export const revalidate = 300;

export default function Home() {
  return (
    <main>
      <HeroSlider />
      
      <div id="prodotti" className="scroll-mt-28">
      <Suspense fallback={<ProductSliderSkeleton />}>
        <ProductSliderWrapper
          title="Ultimi"
          subtitle="Le ultime novità dello shop"
          showWishlist={true}
          campaignIds={["00576556", "00576559", "00576585"]}
        />
      </Suspense>
      </div>

      <TrustBar />
      
      <div>
        <Suspense fallback={<ProductCustomizerSkeleton />}>
          <ProductCustomizer />
        </Suspense>
        
        <Suspense fallback={<CampaignSectionSkeleton />}>
          <CampaignSection
            campaignIds={["00576621", "00576619", "00576618", "00576617", "00576612", "00580303"]}
            title="Accessori"
            subtitle=""
            showWishlist={true}
          />
        </Suspense>
        
        <Suspense fallback={<MixMatchSkeleton />}>
          <MixMatch />
        </Suspense>
        
        <Suspense fallback={<AllProductsSkeleton />}>
          <MasonryGrid 
            title="Tutti i Prodotti"
            subtitle="Scopri la nostra intera collezione"
            showWishlist={true}
            // When no campaignIds is passed, uses global config (enabled/excluded)
            // campaignIds={["00560566"]}
          />
        </Suspense>
      </div>
    </main>
  );
}
