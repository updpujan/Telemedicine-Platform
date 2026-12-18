import express from 'express';
import { authenticateUser } from '../middlewares/auth.middleware.js';
import { authorizeRoles } from '../middlewares/authorize.middleware.js';
import validationMiddleware from '../validations/validation.middleware.js';
import { paymentCallbackQuerySchema, paymentHistoryQuerySchema } from '../schema/payment.schema.js';
import {
  getPaymentHistoryController,
  khaltiCallbackController,
} from '../controllers/payment.controller.js';

const router = express.Router();

router.get(
  '/khalti/callback',
  validationMiddleware({ query: paymentCallbackQuerySchema }),
  khaltiCallbackController,
);
router.get(
  '/history',
  authenticateUser,
  authorizeRoles(['PATIENT', 'DOCTOR', 'ADMIN']),
  validationMiddleware({ query: paymentHistoryQuerySchema }),
  getPaymentHistoryController,
);
router.get('/ok', (_req, res) => {
  res.send('Payment successful');
});

export default router;
