import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
} from "../../middleware/auth";
import {
    createPaymentRecord,
    getAllPayments,
    getMyPayments,
    getPaymentById,
    handleWebhook,
    initializePayment,
    verifyPayment,
} from "#src/controller/payment";

const router = Router();

// Protected routes (require authentication)
router.post("/create", requireAdminAuthValidation, createPaymentRecord);
router.post("/all", requireAdminAuthValidation, getAllPayments);
router.post("/initialize", requireAnyAuthRoleValidation, initializePayment);
router.get("/verify", requireAnyAuthRoleValidation, verifyPayment);
router.get("/:id", requireAnyAuthRoleValidation, getPaymentById);
router.get("/", requireAnyAuthRoleValidation, getMyPayments);

// Webhook endpoint (public, but should be secured with signatures)
router.post("/webhook", handleWebhook);

export default router;
