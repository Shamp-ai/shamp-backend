import axios from 'axios';

const AUTUMN_SECRET_KEY = process.env.AUTUMN_SECRET_KEY!;
const BASE_URL = 'https://api.useautumn.com/v1';

function getHeaders() {
  return {
    Authorization: `Bearer ${AUTUMN_SECRET_KEY}`,
    'Content-Type': 'application/json',
  };
}

/**
 * Attach (purchase) a product for a workspace.
 * This wraps Autumn's `/attach` endpoint.
 *
 * @param workspaceId  Workspace ID – used as Autumn `customer_id`.
 * @param productId    The Autumn product ID to attach.
 * @param customerName Name of the workspace (or admin) – passed to customer_data.
 * @param customerEmail Email of the workspace admin – passed to customer_data.
 * @param successUrl   Optional success redirect URL (defaults to `/home`).
 */
export async function attachProduct({
  workspaceId,
  productId,
  customerName,
  customerEmail,
  successUrl,
  forceCheckout = false,
}: {
  workspaceId: string;
  productId: string;
  customerName: string;
  customerEmail: string;
  successUrl?: string;
  forceCheckout?: boolean;
}) {
  try {
    const payload: any = {
      customer_id: workspaceId,
      product_id: productId,
      customer_data: {
        name: customerName,
        email: customerEmail,
      },
    };

    if (forceCheckout) {
      payload.force_checkout = true;
    }

    // Only include success_url when explicitly supplied by caller
    if (successUrl) {
      payload.success_url = successUrl;
    }

    const { data } = await axios.post(
      `${BASE_URL}/attach`,
      payload,
      { headers: getHeaders() }
    );

    return data as {
      checkout_url?: string;
      success?: boolean;
      message?: string;
    };
  } catch (error: any) {
    // Log and re-throw for the caller to handle
    console.error('Autumn attachProduct error:', error);
    throw error;
  }
}

/**
 * Check whether a workspace (customer) is allowed to use a given feature or product.
 * Mirrors Autumn's `/check` endpoint. Returns the full response from Autumn.
 *
 * @param workspaceId Workspace / customer id in Autumn.
 * @param options Additional options – you must provide either featureId or productId.
 */
export async function checkPermission(
  workspaceId: string,
  {
    featureId,
    productId,
    requiredBalance,
    sendEvent = false,
    withPreview = false,
    entityId,
    customerData,
  }: {
    featureId?: string;
    productId?: string;
    requiredBalance?: number;
    sendEvent?: boolean;
    withPreview?: boolean;
    entityId?: string;
    customerData?: Record<string, any>;
  }
) {
  if (!featureId && !productId) {
    throw new Error('Either featureId or productId is required for checkPermission');
  }

  const payload: any = {
    customer_id: workspaceId,
    send_event: sendEvent,
    with_preview: withPreview,
  };

  if (requiredBalance !== undefined) payload.required_balance = requiredBalance;
  if (featureId) payload.feature_id = featureId;
  if (productId) payload.product_id = productId;
  if (entityId) payload.entity_id = entityId;
  if (customerData) payload.customer_data = customerData;

  const { data } = await axios.post(`${BASE_URL}/check`, payload, {
    headers: getHeaders(),
  });

  return data as {
    allowed: boolean;
    code: string;
    balance?: { balance: number; required_balance: number };
    customer_id: string;
    feature_id?: string;
    product_id?: string;
    feature_preview?: any;
    product_preview?: any;
  };
}

/**
 * Track usage of a feature for billing purposes.
 * Mirrors Autumn's `/track` endpoint.
 */
export async function trackUsage({
  workspaceId,
  featureId,
  value = 1,
  entityId,
  eventName,
  idempotencyKey,
  properties,
  customerData,
}: {
  workspaceId: string;
  featureId?: string;
  eventName?: string;
  value?: number;
  entityId?: string;
  idempotencyKey?: string;
  properties?: Record<string, any>;
  customerData?: Record<string, any>;
}) {
  if (!featureId && !eventName) {
    throw new Error('Either featureId or eventName is required for trackUsage');
  }

  const payload: any = {
    customer_id: workspaceId,
    value,
  };
  if (featureId) payload.feature_id = featureId;
  if (eventName) payload.event_name = eventName;
  if (entityId) payload.entity_id = entityId;
  if (idempotencyKey) payload.idempotency_key = idempotencyKey;
  if (properties) payload.properties = properties;
  if (customerData) payload.customer_data = customerData;

  const { data } = await axios.post(`${BASE_URL}/track`, payload, {
    headers: getHeaders(),
  });

  return data as {
    id: string;
    code: string;
    customer_id: string;
    feature_id?: string;
    event_name?: string;
  };
}

/**
 * Retrieve an aggregated view of the customer's (workspace) billing state –
 * active products, metered feature balances, boolean feature flags, etc.
 * This wraps Autumn's `GET /customers/{customer_id}/summary` endpoint.
 *
 * The exact shape of the response is controlled by Autumn; we simply return
 * the raw JSON so callers can deal with whatever fields they need.
 */
export async function getCustomerSummary(workspaceId: string) {
  if (!workspaceId) throw new Error('workspaceId is required');
  try {
    const { data } = await axios.get(`${BASE_URL}/customers/${workspaceId}`, {
      headers: getHeaders(),
    });
    return data as any;
  } catch (error: any) {
    console.error('Autumn getCustomerSummary error:', error?.response?.data || error);
    throw error;
  }
}

/**
 * Cancel (detach) a product for a workspace / customer.
 * Wraps Autumn's `/cancel` endpoint.
 */
export async function cancelProduct({
  workspaceId,
  productId,
}: {
  workspaceId: string;
  productId: string;
}) {
  try {
    const payload = {
      customer_id: workspaceId,
      product_id: productId,
    };

    const { data } = await axios.post(`${BASE_URL}/cancel`, payload, {
      headers: getHeaders(),
    });

    return data as { success: boolean; message?: string };
  } catch (error: any) {
    console.error('Autumn cancelProduct error:', error?.response?.data || error);
    throw error;
  }
}

/**
 * Retrieve details for a single product.
 * Wraps Autumn's `GET /products/{id}` endpoint.
 */
export async function getProduct(productId: string) {
  if (!productId) throw new Error('productId is required');
  try {
    const { data } = await axios.get(`${BASE_URL}/products/${productId}`, {
      headers: getHeaders(),
    });
    return data as any;
  } catch (error: any) {
    console.error('Autumn getProduct error:', error?.response?.data || error);
    throw error;
  }
}

/**
 * Generate a Billing Portal URL for a customer so they can manage subscription & invoices.
 * Mirrors Autumn's `POST /customers/portal` endpoint.
 *
 * @param workspaceId Workspace / customer id in Autumn
 * @param returnUrl Optional URL to return to after portal is closed.
 */
export async function getBillingPortalUrl({
  workspaceId,
  returnUrl,
}: {
  workspaceId: string;
  returnUrl?: string;
}) {
  try {
    // New stable endpoint – returns { customer_id, url }
    const { data } = await axios.get(`${BASE_URL}/customers/${workspaceId}/billing_portal`, {
      headers: getHeaders(),
      params: returnUrl ? { return_url: returnUrl } : undefined,
    });

    // Normalize shape for callers that expect `portal_url`
    if (data && typeof data === 'object' && 'url' in data) {
      return { portal_url: (data as { url: string }).url };
    }

    // Fallback if Autumn starts returning portal_url directly
    return data as { portal_url?: string };
  } catch (error: any) {
    console.error('Autumn getBillingPortalUrl error:', error?.response?.data || error);
    throw error;
  }
}

// Create a new customer (and optionally attach an initial product).
export async function createCustomer({
  workspaceId,
  customerName,
  customerEmail,
}: {
  workspaceId: string;
  customerName: string;
  customerEmail: string;
}) {
  try {
    const payload: any = {
      id: workspaceId,
      email: customerEmail,
      name: customerName,
    };


    const { data } = await axios.post(`${BASE_URL}/customers`, payload, {
      headers: getHeaders(),
    });

    return data as any;
  } catch (error: any) {
    console.error('Autumn createCustomer error:', error);
    throw error;
  }
} 