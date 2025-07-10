import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireWorkspaceContext } from '../middleware/workspace';
import { getBillingSummary, attachProductCheckout } from '../controllers/billing.controller';

const router = Router();

// All routes require auth and workspace context
router.use(requireAuth);
router.use(requireWorkspaceContext);

router.get('/summary', getBillingSummary);
router.post('/attach-product', attachProductCheckout);

export default router; 