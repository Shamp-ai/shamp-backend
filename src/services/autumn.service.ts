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
}: {
  workspaceId: string;
  productId: string;
  customerName: string;
  customerEmail: string;
  successUrl?: string;
}) {
  // Build absolute success URL – required by Stripe Checkout
  const FULL_SUCCESS_URL = successUrl || `${process.env.FRONTEND_BASE_URL || 'http://localhost:3000'}/home`;

  try {
    const { data } = await axios.post(
      `${BASE_URL}/attach`,
      {
        customer_id: workspaceId,
        product_id: productId,
        force_checkout: true,
        success_url: FULL_SUCCESS_URL,
        customer_data: {
          name: customerName,
          email: customerEmail,
        },
      },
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