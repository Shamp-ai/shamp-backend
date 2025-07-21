import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireWorkspaceContext } from '../middleware/workspace';
import { validateBody } from '../middleware/validate';
import { z } from 'zod';
import { getBillingSummary, attachProductCheckout, getProductInfo, createBillingPortalSession } from '../controllers/billing.controller';

const attachSchema = z.object({
  productId: z.string().min(1),
  forceCheckout: z.boolean().optional(),
});

const router = Router();

// All routes require auth and workspace context
router.use(requireAuth);
router.use(requireWorkspaceContext);

router.get('/summary', getBillingSummary);
router.post('/attach-product', validateBody(attachSchema), attachProductCheckout);

// Billing portal
router.post('/portal-url', createBillingPortalSession);

// Fetch single product details
router.get('/product/:productId', getProductInfo);

export default router; 