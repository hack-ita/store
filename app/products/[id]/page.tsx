import { notFound } from 'next/navigation';
import { productService } from '@/lib/services/productService';
import { hoplixService, type HoplixCampaignDetail } from '@/lib/services/hoplixService';
import { isValidCampaignId } from '@/lib/checkout';
import { parseColors } from '@/lib/colorUtils';
import ProductDetailClient from '@/components/ProductDetailClient';

const apiKey = process.env.HOPLIX_API_KEY;
const apiSecret = process.env.HOPLIX_API_SECRET;

if (apiKey && apiSecret) {
  hoplixService.initialize(apiKey, apiSecret);
}

function buildImageUrl(baseUrl: string, colorCode: string): string {
  if (!baseUrl) return '';
  return baseUrl.replace(/\/([^/]+)(\/\d+\/)$/, `/${colorCode}$2`);
}

function getBaseImageFromPreview(preview: Array<Record<string, string>> | undefined): string {
  if (!preview || !preview[0]) return '';
  const key = Object.keys(preview[0]).find(k => k.startsWith('front-'));
  return key ? preview[0][key] : '';
}

function transformCampaignProduct(campaign: HoplixCampaignDetail | null, campaignId: string, slug: string) {
  if (!campaign || !campaign.products) return null;

  const found = campaign.products.find((p) => {
    const productSlug = (p['product-name'] || '')
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-');
    return productSlug === slug || p['product-id'] === slug || p['product-code'] === slug;
  });

  if (!found) return null;

  const colors = parseColors(found['product-color'] || '');
  const sizes = (found['product-size'] || '').split(',').map((s) => s.trim());

  const baseImage = getBaseImageFromPreview(found.preview);
  const allImages = colors.length > 0
    ? colors.map(color => buildImageUrl(baseImage, color.imageKey) || baseImage || '/images/hero-1.png')
    : [baseImage || '/images/hero-1.png'];

  return {
    id: found['product-id'],
    name: found['product-name'],
    slug: (found['product-name'] || '').toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-'),
    image: allImages[0] || '/images/hero-1.png',
    images: allImages,
    price: parseFloat(String(found['product-price'])) || 0,
    originalPrice: null,
    category: campaign.name || 'Prodotti',
    categorySlug: (campaign.name || 'prodotti').toLowerCase().replace(/\s+/g, '-'),
    badge: '',
    badgeColor: '',
    description: campaign.description || '',
    features: [
      `Product Code: ${found['product-code']}`,
      `Available Colors: ${found['product-color'] || ''}`,
      `Available Sizes: ${found['product-size'] || ''}`,
    ],
    sizes,
    colors,
    rating: 4.5,
    reviews: 0,
    inStock: true,
    productCode: found['product-code'],
    campaignId,
  };
}

type CampaignPageProduct = NonNullable<ReturnType<typeof transformCampaignProduct>>;

async function findInCampaign(campaignId: string, slug: string): Promise<CampaignPageProduct | null> {
  try {
    return transformCampaignProduct(await hoplixService.getCampaign(campaignId), campaignId, slug);
  } catch (err) {
    console.error(`Error fetching requested campaign ${campaignId}:`, err);
    return null;
  }
}

async function findInActiveCampaigns(slug: string): Promise<CampaignPageProduct | null> {
  try {
    for (const campaign of await hoplixService.listCampaigns()) {
      const campaignId = campaign.id_campaign || campaign.campaign_id || campaign.id || campaign.url;
      if (!campaignId) continue;

      // Only search active campaigns
      const status = (campaign.status || '').toLowerCase().trim();
      if (status && status !== 'attiva') continue;

      const product = transformCampaignProduct(await hoplixService.getCampaign(campaignId), campaignId, slug);
      if (product) return product;
    }
  } catch (err) {
    console.error('Error searching campaigns:', err);
  }
  return null;
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ campaign?: string }>;
}) {
  const { id } = await params;
  const { campaign: campaignParam } = await searchParams;
  console.log(`🔍 Product page fetching: ${id}` + (campaignParam ? ` from campaign: ${campaignParam}` : ''));

  // Strategy 1: If a specific campaign was requested via ?campaign= param, try that first
  if (campaignParam && isValidCampaignId(campaignParam)) {
    const product = await findInCampaign(campaignParam, id);
    if (product) {
      console.log(`✅ Found in requested campaign ${campaignParam}: ${product.name}`);
      return <ProductDetailClient initialProduct={product} />;
    }
  }

  // Strategy 2: Search active campaigns — returns campaign design images
  const fromActive = await findInActiveCampaigns(id);
  if (fromActive) {
    console.log(`✅ Found in campaign ${fromActive.campaignId}: ${fromActive.name}`);
    return <ProductDetailClient initialProduct={fromActive} />;
  }

  // Strategy 3: Fall back to direct Hoplix catalog lookup
  const directProduct = await productService.getProduct(id);
  if (directProduct) {
    console.log(`✅ Found via catalog lookup: ${directProduct.name}`);
    return <ProductDetailClient initialProduct={directProduct} />;
  }

  console.log(`❌ Product not found: ${id}`);
  notFound();
}
