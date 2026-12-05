import { notFound } from 'next/navigation';
import { hoplixService } from '@/lib/services/hoplixService';
import { parseColors } from '@/lib/colorUtils';
import { config } from '@/lib/config';
import CategoryClient, { type CategoryProduct } from '@/components/CategoryClient';

// Initialize Hoplix service
const apiKey = process.env.HOPLIX_API_KEY;
const apiSecret = process.env.HOPLIX_API_SECRET;

if (apiKey && apiSecret) {
  hoplixService.initialize(apiKey, apiSecret);
  console.log('✅ Hoplix service initialized in category page');
}

// Build a color-specific image URL by swapping the color segment in the Hoplix CDN URL.
// CDN pattern: /showimaged/Front/{campaignId}/{productSlug}/{color}/{size}/
function buildImageUrl(baseUrl: string, colorCode: string): string {
  if (!baseUrl) return '';
  return baseUrl.replace(/\/([^/]+)(\/\d+\/)$/, `/${colorCode}$2`);
}

// Get the base CDN URL from a product's preview object
function getBaseImageFromPreview(preview: Array<Record<string, string>> | undefined): string {
  if (!preview || !preview[0]) return '';
  const anyFrontKey = Object.keys(preview[0]).find(key => key.startsWith('front-'));
  return anyFrontKey ? preview[0][anyFrontKey] : '';
}

// Server Component - params must be awaited
export default async function CategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  console.log(`🔍 Category page fetching for slug: ${slug}`);

  // Get all campaigns to find the matching one
  const campaigns = await hoplixService.listCampaigns();
  console.log(`📋 Found ${campaigns?.length || 0} campaigns`);

  // Find campaign by URL or ID
  let foundCampaign = campaigns?.find((c) =>
    c.url === slug ||
    c.url?.includes(slug) ||
    slug.includes(c.url) ||
    c.id_campaign === slug
  );

  // If not found by URL, try by name
  if (!foundCampaign) {
    foundCampaign = campaigns?.find((c) =>
      c.name?.toLowerCase().replace(/\s+/g, '-') === slug ||
      c.name?.toLowerCase().includes(slug)
    );
  }

  if (!foundCampaign) {
    console.log(`❌ Campaign not found for slug: ${slug}`);
    notFound();
  }

  console.log(`✅ Found campaign: ${foundCampaign.name} (${foundCampaign.id_campaign})`);

  // Get full campaign details with products (excluded campaigns are not for sale)
  const campaignId = foundCampaign.id_campaign || foundCampaign.campaign_id || foundCampaign.id;
  if (!campaignId || config.excludedCampaigns.includes(campaignId)) {
    notFound();
  }
  const campaignDetail = await hoplixService.getCampaign(campaignId);
  if (!campaignDetail) {
    console.log(`❌ Campaign details unavailable for ${campaignId}`);
    notFound();
  }
  const campaignProducts = campaignDetail.products || [];

  // Transform campaign products directly — no allProducts lookup needed
  const enrichedProducts: CategoryProduct[] = campaignProducts
    .map((p): CategoryProduct => {
      // Build image URLs directly from preview data (same logic as productService)
      const baseImage = getBaseImageFromPreview(p.preview);
      const firstColor = p['product-color']?.split(',')[0]?.trim().toLowerCase() || 'black';
      const mainImage = buildImageUrl(baseImage, firstColor) || baseImage || '/images/hero-1.png';

      // Build per-color images array
      const colorList = p['product-color']
        ?.split(',')
        .map((c: string) => c.trim().toLowerCase())
        .filter(Boolean) || [];

      const images = colorList.length > 0
        ? colorList.map((color: string) => buildImageUrl(baseImage, color) || baseImage || '/images/hero-1.png')
        : [mainImage];

      console.log(`🖼️ "${p['product-name']}" baseImage: ${baseImage} → mainImage: ${mainImage}`);

      const productSlug = p['product-name']
        ?.toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/\s+/g, '-') || 'product';

      return {
        id: p['product-id'],
        name: p['product-name'],
        slug: productSlug,
        price: parseFloat(String(p['product-price'])) || 0,
        originalPrice: null,
        image: mainImage,
        images: images,
        category: campaignDetail.name,
        categorySlug: slug,
        badgeColor: 'text-primary',
        description: campaignDetail.description || '',
        features: [
          `Available Colors: ${p['product-color'] || ''}`,
          `Available Sizes: ${p['product-size'] || ''}`,
        ],
        sizes: p['product-size']?.split(',').map((s: string) => s.trim()) || [],
        colors: parseColors(p['product-color'] || ''),
        rating: 4.5,
        reviews: 0,
        inStock: true,
        productCode: p['product-code'],
        campaignId,
      };
    })
    .filter((p) => p && p.name);

  console.log(`📦 Built ${enrichedProducts.length} products for category`);

  return (
    <CategoryClient
      initialCampaign={campaignDetail}
      initialProducts={enrichedProducts}
    />
  );
}