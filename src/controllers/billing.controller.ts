import { Request, Response } from 'express';
import { getCustomerSummary, attachProduct, getProduct, getBillingPortalUrl } from '../services/autumn.service';
import { getUserWorkspaceRole } from '../utils/permissions';
import Workspace from '../models/workspace.model';
import User from '../models/user.model';

/**
 * GET /api/billing/summary
 * Returns the current Autumn customer summary (plan, balances, feature flags).
 */
export const getBillingSummary = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    const summary = await getCustomerSummary(req.workspaceId);
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Failed to fetch billing summary' });
  }
};

/**
 * POST /api/billing/attach-product
 * Body: { productId: string, successUrl?: string }
 * Initiates an Autumn Checkout session to upgrade/downgrade the workspace plan.
 */
export const attachProductCheckout = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Only workspace admins can upgrade billing
    const role = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Only workspace admins can change billing plan' });
    }

    const { productId, forceCheckout } = req.body as { productId?: string; forceCheckout?: boolean };
    if (!productId) {
      return res.status(400).json({ error: 'productId is required' });
    }

    // Always redirect back to the app’s home page after checkout.
    const finalSuccessUrl = `${process.env.FRONTEND_URL}/home`;

    // Get workspace & admin email/name for customer_data
    const workspace = await Workspace.findById(req.workspaceId);
    const userDoc = await User.findById(req.user._id);

    if (!workspace || !userDoc) {
      return res.status(404).json({ error: 'Workspace or user not found' });
    }

    const result = await attachProduct({
      workspaceId: workspace._id.toString(),
      productId,
      customerName: workspace.name,
      customerEmail: userDoc.email,
      successUrl: finalSuccessUrl,
      forceCheckout,
    });

    res.json(result);
  } catch (err: any) {
    console.error('attachProductCheckout error:', err?.response?.data || err);
    res.status(500).json({ error: (err as Error).message || 'Failed to create checkout session' });
  }
};

/**
 * POST /api/billing/portal-url
 * Generates a customer billing portal URL for subscription & payment management.
 */
export const createBillingPortalSession = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Only workspace admins
    const role = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Only workspace admins can access billing portal' });
    }

    const returnUrl = `${process.env.FRONTEND_URL}/settings`;

    const result = await getBillingPortalUrl({ workspaceId: req.workspaceId, returnUrl });
    res.json(result);
  } catch (err) {
    console.error('createBillingPortalSession error:', err);
    res.status(500).json({ error: (err as Error).message || 'Failed to create billing portal session' });
  }
};

/**
 * GET /api/billing/product/:productId
 * Returns details of a specific Autumn product.
 */
export const getProductInfo = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Only workspace admins can view product details
    const role = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Only workspace admins can view product information' });
    }

    const { productId } = req.params as { productId?: string };
    if (!productId) {
      return res.status(400).json({ error: 'productId param required' });
    }

    const product = await getProduct(productId);
    res.json(product);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Failed to fetch product info' });
  }
}; 