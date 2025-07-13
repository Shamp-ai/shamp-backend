import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireWorkspaceContext } from '../middleware/workspace';
import { getBillingSummary, attachProductCheckout, getProductInfo, createBillingPortalSession } from '../controllers/billing.controller';

const router = Router();

// All routes require auth and workspace context
router.use(requireAuth);
router.use(requireWorkspaceContext);

router.get('/summary', getBillingSummary);
router.post('/attach-product', attachProductCheckout);

// Billing portal
router.post('/portal-url', createBillingPortalSession);

// Fetch single product details
router.get('/product/:productId', getProductInfo);

export default router; 