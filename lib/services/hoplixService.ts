import { unstable_cache } from 'next/cache';

/** How long campaign data may be served from the Next.js data cache, in seconds. */
export const CATALOG_REVALIDATE_SECONDS = 300;
/** Cache tag of every cached campaign read: `revalidateTag('hoplix-catalog')` refreshes them all. */
export const CATALOG_CACHE_TAG = 'hoplix-catalog';

export interface HoplixProduct {
  'product-code': string;
  name: string;
  colors: string;
  description: string | null;
  sizes: string;
  'base-cost': string;
  'base-cost-back': string;
  'production days': string;
  'printable-area': string;
  orientation: string;
  weight: string;
  preview?: Array<Record<string, string>>;
}

export interface HoplixProductResponse {
  status: number;
  'product-list'?: HoplixProduct[];
  'product-info'?: HoplixProduct;
  'additional-product'?: HoplixProduct[];
  requested?: string;
  message?: string;
}

export interface CampaignProduct {
  'product-code': string;
  'product-color': string;
  'product-price': number;
}

export interface CreateCampaignData {
  name: string;
  description: string;
  url: string;
  private: 'n' | 'y';
  oneshot?: 'on';
  'campaign-duration': string | 0;
  front: string;
  back?: string;
  insidelabel?: string;
  currency: 'EUR';
  'product-code': string;
  'product-color': string;
  'product-price': number;
  'additional-product'?: CampaignProduct[];
}

export interface CreateCampaignResponse {
  status: number;
  campaign_id?: string;
  link?: string;
  message?: string;
}

export interface OrderProduct {
  'campaign-id': string;
  'product-id': string;
  'product-color': string;
  'product-size': string;
  quantity: number;
}

export interface CreateOrderData {
  products: OrderProduct[];
  'shipping-mode': 'economy' | 'tracked' | 'express' | 'fob';
  order_reference?: string;
  'payment-method'?: 'credit-card' | 'wallet';
  'client-email'?: string;
  'shipping-info': {
    name: string;
    surname: string;
    address: string;
    'address-more'?: string;
    'zip-code': string;
    city: string;
    province: string;
    'country-code': string;
  };
}

export interface CreateOrderResponse {
  status: number;
  'order-id'?: string;
  total?: number;
  'shipping-cost'?: number;
  message?: string;
}

export interface OrderStatusResponse {
  status: number;
  'order-status'?: string;
  'shipping-code'?: string;
  'tracking-url'?: string;
  message?: string;
}

export interface OrderInfo {
  'order-id': string;
  'your-order-number': string;
  'order-date': string;
  type: string;
  'order-status': string;
  'shipping-cost': number;
  'shipping-code': string;
  'tracking-url': string;
  'product-order': Array<{
    'campaign-id': string;
    'product-code': string;
    'product-name': string;
    size: string;
    color: string;
    quantity: number;
    'unit-price': number;
    'total-price': number;
  }>;
}

/** One product of a campaign, as /info-campaign returns it. */
export interface HoplixCampaignProduct {
  'product-id': string;
  'product-code': string;
  'product-name': string;
  'product-price': string | number;
  'product-color'?: string;
  'product-size'?: string;
  preview?: Array<Record<string, string>>;
}

/** A campaign with its products, as /info-campaign returns it. */
export interface HoplixCampaignDetail {
  name: string;
  description?: string;
  products?: HoplixCampaignProduct[];
}

export interface HoplixCampaign {
  id_campaign?: string;
  campaign_id?: string;
  id?: string;
  name: string;
  url: string;
  description?: string;
  status?: string;
  'Creation Date'?: string;
  'Initial Date'?: string;
  'End Date'?: string;
  view?: number;
  'campaign products'?: Array<{
    name: string;
    price: string;
    colors: string;
  }>;
}

export interface HoplixOrderSummary {
  'order-id': string;
  'order-status': string;
  'shipping-code': string;
  'tracking-url': string;
}

class HoplixService {
  private apiKey: string | null = null;
  private apiSecret: string | null = null;
  private baseUrl = 'https://api.hoplix.com/v1';
  private initialized = false;

  initialize(apiKey: string, apiSecret: string) {
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.initialized = true;
    console.log('✅ HoplixService initialized');
  }

  /** Encodes one id for use in an endpoint path; rejects "." and ".." (fetch would resolve them). */
  private pathSegment(value: string): string {
    const text = String(value ?? '');
    if (text === '' || text === '.' || text === '..') {
      throw new Error('Invalid Hoplix identifier');
    }
    return encodeURIComponent(text);
  }

  isConfigured(): boolean {
    return this.initialized && !!(this.apiKey && this.apiSecret);
  }

  private async request<T>(endpoint: string, data: Record<string, unknown> = {}, noCache: boolean = false): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error('Hoplix API not configured. Please check your API credentials.');
    }

    const url = `${this.baseUrl}${endpoint}`;
    const payload = JSON.stringify({
      api: this.apiKey,
      secret: this.apiSecret,
      ...data,
    });

    console.log(`📤 POST ${url}`);
    console.log(`📤 Payload keys:`, Object.keys({ api: '***', secret: '***', ...data }));

    // Add timeout to prevent hanging requests
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      console.error(`❌ Request timeout for ${endpoint}`);
      controller.abort();
    }, 30000); // 30 second timeout

    try {
      const fetchOptions: RequestInit = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: payload,
        signal: controller.signal,
      };
      
      if (noCache) {
        fetchOptions.cache = 'no-store';
      }
      
      const response = await fetch(url, fetchOptions);
      clearTimeout(timeoutId);

      const text = await response.text();
      console.log(`📥 Response status: ${response.status}`);
      console.log(`📥 Response body length: ${text.length} chars`);
      
      if (!text || text.trim() === '') {
        console.error('❌ Empty response from API');
        throw new Error('Empty response from API');
      }
      
      let responseData;
      try {
        responseData = JSON.parse(text);
      } catch {
        console.error('❌ Failed to parse JSON:', text.substring(0, 200));
        throw new Error('Invalid JSON response from API');
      }
      
      if (responseData.status) {
        console.log('📥 Response status from API:', responseData.status);
        
        if (responseData.status === 201 && responseData.message === 'Authentication required') {
          console.error('❌ Authentication failed. Please check your API Key and Secret Key.');
        }
      } else {
        console.log('📥 Response is direct data (no status wrapper)');
      }
      
      return responseData;
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error && error.name === 'AbortError') {
        console.error(`❌ Request timeout for ${endpoint} after 30 seconds`);
        throw new Error(`Request timeout for ${endpoint}`);
      }
      console.error('❌ Network error in request:', error);
      throw error;
    }
  }

  // ==================== PRODUCTS ====================
  
  async getAllProducts(): Promise<HoplixProduct[]> {
    try {
      console.log('🌐 Making API request to /product-list');
      const response = await this.request<HoplixProductResponse>('/product-list', {});
      
      console.log('📡 Raw response:', JSON.stringify(response).substring(0, 500));
      
      if (response.status === 200 && response['product-list']) {
        console.log(`✅ Found ${response['product-list'].length} products`);
        return response['product-list'];
      }
      
      if (response.message) {
        console.error('API Error:', response.message);
      }
      
      return [];
    } catch (error) {
      console.error('Error in getAllProducts:', error);
      return [];
    }
  }

  async getProduct(productCode: string): Promise<{
    product: HoplixProduct | null;
    additionalProducts: HoplixProduct[];
  }> {
    const response = await this.request<HoplixProductResponse>(`/product-info/${this.pathSegment(productCode)}`, {});
    
    if (response.status === 200 && response['product-info']) {
      return {
        product: response['product-info'],
        additionalProducts: response['additional-product'] || [],
      };
    }
    
    console.error('Failed to fetch product:', response.message);
    return { product: null, additionalProducts: [] };
  }

  // ==================== CAMPAIGNS ====================
  
  async createCampaign(data: CreateCampaignData): Promise<CreateCampaignResponse> {
    const response = await this.request<CreateCampaignResponse>('/create-campaign', {
      campaign: data,
    });
    
    return response;
  }

  /**
   * A campaign with its products, or null when Hoplix has no such campaign or fails.
   * Pages read it from a 5-minute cache. The checkout passes `fresh: true` so that it
   * always charges the current Hoplix price.
   */
  async getCampaign(campaignId: string, options: { fresh?: boolean } = {}): Promise<HoplixCampaignDetail | null> {
    try {
      return options.fresh ? await this.fetchCampaign(campaignId) : await this.cachedCampaign(campaignId);
    } catch (error) {
      console.error(`Error fetching campaign ${campaignId}:`, error);
      return null;
    }
  }

  /** All campaigns of the account, from a 5-minute cache; [] when Hoplix fails. */
  async listCampaigns(): Promise<HoplixCampaign[]> {
    try {
      return await this.cachedCampaignList();
    } catch (error) {
      console.error('Error listing campaigns:', error);
      return [];
    }
  }

  // Failures throw, so unstable_cache never stores them: the next request asks Hoplix again,
  // and when a cached entry is stale the old value keeps being served until Hoplix answers.
  private readonly cachedCampaign = unstable_cache(
    (campaignId: string) => this.fetchCampaign(campaignId),
    ['hoplix-campaign'],
    { revalidate: CATALOG_REVALIDATE_SECONDS, tags: [CATALOG_CACHE_TAG] },
  );

  private readonly cachedCampaignList = unstable_cache(
    () => this.fetchCampaignList(),
    ['hoplix-campaign-list'],
    { revalidate: CATALOG_REVALIDATE_SECONDS, tags: [CATALOG_CACHE_TAG] },
  );

  private async fetchCampaign(campaignId: string): Promise<HoplixCampaignDetail> {
    const response = await this.request<{ status: number; campaign?: HoplixCampaignDetail; message?: string }>(
      `/info-campaign/${this.pathSegment(campaignId)}`,
      {},
      true,
    );
    if (response.status === 200 && response.campaign) {
      return response.campaign;
    }
    throw new Error(`Hoplix info-campaign answered ${response.status}: ${response.message ?? 'no campaign'}`);
  }

  private async fetchCampaignList(): Promise<HoplixCampaign[]> {
    // Hoplix answers with a bare array, an object holding "campaigns", or a single campaign.
    const response = await this.request<
      HoplixCampaign[] | (Partial<HoplixCampaign> & { campaigns?: HoplixCampaign[]; message?: string })
    >('/list-campaign', {}, true);
    if (Array.isArray(response)) {
      return response;
    }
    if (response && typeof response === 'object') {
      if (Array.isArray(response.campaigns)) {
        return response.campaigns;
      }
      if (response.id_campaign || response.campaign_id) {
        return [response as HoplixCampaign];
      }
    }
    throw new Error(`Hoplix list-campaign gave no campaigns: ${response?.message ?? 'unexpected answer'}`);
  }

  // ==================== ORDERS ====================
  
  async createOrder(data: CreateOrderData): Promise<CreateOrderResponse> {
    const response = await this.request<CreateOrderResponse>('/create-order', {
      order: data,
    });
    
    return response;
  }

  async createCampaignAndOrder(data: {
    products: Array<{
      'product-code': string;
      front: string;
      back?: string;
      insidelabel?: string;
      'product-color': string;
      'product-size': string;
      quantity: number;
      oneshot?: 'on';
    }>;
    'shipping-mode': 'economy' | 'tracked' | 'express' | 'fob';
    order_reference?: string;
    'payment-method'?: 'credit-card' | 'wallet';
    'shipping-info': CreateOrderData['shipping-info'];
  }): Promise<CreateOrderResponse> {
    const response = await this.request<CreateOrderResponse>('/create-campaign-order', {
      order: data,
    });
    
    return response;
  }

  async getOrderStatus(orderId: string): Promise<OrderStatusResponse> {
    const response = await this.request<OrderStatusResponse>(`/status-order/${this.pathSegment(orderId)}`, {});
    return response;
  }

  async getOrderStatusByReference(orderRef: string): Promise<OrderStatusResponse> {
    const response = await this.request<OrderStatusResponse>('/status-order-reference', {
      'order-ref': orderRef,
    });
    return response;
  }

  async getOrderInfo(orderId: string): Promise<{ status: number; 'order-info'?: OrderInfo; message?: string }> {
    const response = await this.request<{ status: number; 'order-info'?: OrderInfo; message?: string }>(
      `/order-info/${this.pathSegment(orderId)}`,
      {},
    );
    return response;
  }

  async listOrders(): Promise<HoplixOrderSummary[]> {
    const response = await this.request<{ status: number; 'order-list'?: HoplixOrderSummary[] }>('/list-orders', {});
    
    if (response.status === 200 && response['order-list']) {
      return response['order-list'];
    }
    
    return [];
  }

  async cancelOrder(orderId: string): Promise<{ status: number; message?: string }> {
    const response = await this.request<{ status: number; message?: string }>(
      `/cancel-order/${this.pathSegment(orderId)}`,
      {},
    );
    return response;
  }

  async getOrderStatusList(): Promise<Array<{ status: string; meaning: string }>> {
    const response = await this.request<unknown>('/status-order-list', {});
    
    if (Array.isArray(response)) {
      return response as Array<{ status: string; meaning: string }>;
    }
    
    return [];
  }
}

export const hoplixService = new HoplixService();