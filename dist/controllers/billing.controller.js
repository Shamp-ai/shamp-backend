"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getProductInfo = exports.createBillingPortalSession = exports.attachProductCheckout = exports.getBillingSummary = void 0;
const autumn_service_1 = require("../services/autumn.service");
const permissions_1 = require("../utils/permissions");
const workspace_model_1 = __importDefault(require("../models/workspace.model"));
const user_model_1 = __importDefault(require("../models/user.model"));
const errors_1 = require("../utils/errors");
/**
 * GET /api/billing/summary
 * Returns the current Autumn customer summary (plan, balances, feature flags).
 */
const getBillingSummary = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const summary = await (0, autumn_service_1.getCustomerSummary)(req.workspaceId);
        res.json(summary);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch billing summary');
    }
};
exports.getBillingSummary = getBillingSummary;
/**
 * POST /api/billing/attach-product
 * Body: { productId: string, successUrl?: string }
 * Initiates an Autumn Checkout session to upgrade/downgrade the workspace plan.
 */
const attachProductCheckout = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Only workspace admins can upgrade billing
        const role = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (role !== 'admin') {
            return res.status(403).json({ error: 'Forbidden: Only workspace admins can change billing plan' });
        }
        const { productId, forceCheckout } = req.body;
        if (!productId) {
            return res.status(400).json({ error: 'productId is required' });
        }
        // Always redirect back to the app’s home page after checkout.
        const finalSuccessUrl = `${process.env.FRONTEND_URL}/home`;
        // Get workspace & admin email/name for customer_data
        const workspace = await workspace_model_1.default.findById(req.workspaceId);
        const userDoc = await user_model_1.default.findById(req.user._id);
        if (!workspace || !userDoc) {
            return res.status(404).json({ error: 'Workspace or user not found' });
        }
        const result = await (0, autumn_service_1.attachProduct)({
            workspaceId: workspace._id.toString(),
            productId,
            customerName: workspace.name,
            customerEmail: userDoc.email,
            successUrl: finalSuccessUrl,
            forceCheckout,
        });
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create checkout session');
    }
};
exports.attachProductCheckout = attachProductCheckout;
/**
 * POST /api/billing/portal-url
 * Generates a customer billing portal URL for subscription & payment management.
 */
const createBillingPortalSession = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Only workspace admins
        const role = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (role !== 'admin') {
            return res.status(403).json({ error: 'Forbidden: Only workspace admins can access billing portal' });
        }
        const returnUrl = `${process.env.FRONTEND_URL}/settings`;
        const result = await (0, autumn_service_1.getBillingPortalUrl)({ workspaceId: req.workspaceId, returnUrl });
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create billing portal session');
    }
};
exports.createBillingPortalSession = createBillingPortalSession;
/**
 * GET /api/billing/product/:productId
 * Returns details of a specific Autumn product.
 */
const getProductInfo = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Only workspace admins can view product details
        const role = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (role !== 'admin') {
            return res.status(403).json({ error: 'Forbidden: Only workspace admins can view product information' });
        }
        const { productId } = req.params;
        if (!productId) {
            return res.status(400).json({ error: 'productId param required' });
        }
        const product = await (0, autumn_service_1.getProduct)(productId);
        res.json(product);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch product info');
    }
};
exports.getProductInfo = getProductInfo;
