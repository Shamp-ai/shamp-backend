"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_1 = require("../middleware/auth");
const workspace_1 = require("../middleware/workspace");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const billing_controller_1 = require("../controllers/billing.controller");
const attachSchema = zod_1.z.object({
    productId: zod_1.z.string().min(1),
    forceCheckout: zod_1.z.boolean().optional(),
});
const productParamSchema = zod_1.z.object({ productId: zod_1.z.string().regex(/^[a-zA-Z0-9_-]+$/, 'Invalid product id') });
const router = (0, express_1.Router)();
// All routes require auth and workspace context
router.use(auth_1.requireAuth);
router.use(workspace_1.requireWorkspaceContext);
router.get('/summary', billing_controller_1.getBillingSummary);
router.post('/attach-product', (0, validate_1.validateBody)(attachSchema), billing_controller_1.attachProductCheckout);
// Billing portal
router.post('/portal-url', billing_controller_1.createBillingPortalSession);
// Fetch single product details
router.get('/product/:productId', (0, validate_1.validateParams)(productParamSchema), billing_controller_1.getProductInfo);
exports.default = router;
