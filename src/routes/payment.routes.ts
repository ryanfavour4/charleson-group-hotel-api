import { Router } from "express";
import { verifyToken } from "../middleware/auth";
import * as paymentController from "../controllers/payment.controller";

const router = Router();

// Protected routes (require authentication)
router.post("/initialize", verifyToken, paymentController.initializePayment);
router.get("/verify", verifyToken, paymentController.verifyPayment);
router.get("/:id", verifyToken, paymentController.getPayment);
router.get("/", verifyToken, paymentController.getMyPayments);

// Webhook endpoint (public, but should be secured with signatures)
router.post("/webhook", paymentController.handleWebhook);

export default router;
