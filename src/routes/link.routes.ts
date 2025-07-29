import { Router } from 'express';
import LinkModel from '../models/link.model';

const router = Router();

router.get('/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    const link = await LinkModel.findOne({ slug });
    if (!link) return res.status(404).json({ error: 'Link not found' });
    // Permanent redirect could be 301; but use 302 to preserve stats in future
    return res.redirect(link.originalUrl);
  } catch (err) {
    console.error('Short link redirect error:', err);
    return res.status(500).json({ error: 'Failed to redirect' });
  }
});

export default router; 