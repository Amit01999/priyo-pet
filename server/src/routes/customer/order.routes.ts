import { Router } from 'express';
import { requireCustomerAuth } from '../../middlewares/requireCustomerAuth.js';
import { publicSubmitLimiter } from '../../middlewares/rateLimiters.js';
import {
  checkout,
  recoverCheckout,
  listMyOrders,
  getMyOrderSummary,
  getMyOrder,
  cancelMyOrder,
  getMyInvoicePdf,
} from '../../controllers/order.controller.js';

const router = Router();

router.use(requireCustomerAuth);
router.post('/', publicSubmitLimiter, checkout);
router.post('/checkout/recover', publicSubmitLimiter, recoverCheckout);
router.get('/', listMyOrders);
router.get('/summary', getMyOrderSummary);
router.get('/:id', getMyOrder);
router.patch('/:id/cancel', cancelMyOrder);
router.get('/:id/invoice.pdf', getMyInvoicePdf);

export default router;
