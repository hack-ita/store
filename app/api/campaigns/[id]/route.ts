import { NextResponse } from 'next/server';
import { hoplixService } from '@/lib/services/hoplixService';
import { isValidCampaignId } from '@/lib/checkout';
import { config } from '@/lib/config';

const CAMPAIGN_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=3600';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const apiKey = process.env.HOPLIX_API_KEY;
  const apiSecret = process.env.HOPLIX_API_SECRET;
  
  if (!apiKey || !apiSecret) {
    return NextResponse.json({ error: 'Missing API credentials' }, { status: 500 });
  }
  
  hoplixService.initialize(apiKey, apiSecret);
  
  try {
    // ✅ IMPORTANT: Must await params in Next.js 16
    const { id } = await params;

    // The id ends up in the Hoplix URL path: accept only plain campaign ids/slugs,
    // and never serve campaigns the store excludes site-wide.
    if (!isValidCampaignId(id) || config.excludedCampaigns.includes(id)) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    console.log(`🔍 API route fetching campaign: ${id}`);
    const campaign = await hoplixService.getCampaign(id);
    
    if (campaign) {
      // Same lifetime as the server-side campaign cache. Only for display: the checkout reprices from Hoplix.
      return NextResponse.json({ campaign }, { headers: { 'Cache-Control': CAMPAIGN_CACHE_CONTROL } });
    } else {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }
  } catch (error) {
    console.error('Error fetching campaign:', error);
    return NextResponse.json({ error: 'Failed to fetch campaign' }, { status: 500 });
  }
}