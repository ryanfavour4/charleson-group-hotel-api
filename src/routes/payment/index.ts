import { Router } from "express";
import { requireAnyAuthRoleValidation } from "../../middleware/auth";
import {
    getMyPayments,
    getPaymentById,
    handleWebhook,
    initializePayment,
    verifyPayment,
} from "#src/controller/payment";

const router = Router();

// Protected routes (require authentication)
router.post("/initialize", requireAnyAuthRoleValidation, initializePayment);
router.get("/verify", requireAnyAuthRoleValidation, verifyPayment);
router.get("/:id", requireAnyAuthRoleValidation, getPaymentById);
router.get("/", requireAnyAuthRoleValidation, getMyPayments);

// Webhook endpoint (public, but should be secured with signatures)
router.post("/webhook", handleWebhook);

export default router;
