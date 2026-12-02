import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
    requireRole,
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
import {
    exportFinancialPayments,
    getFinancialReportSummary,
    refundPayment,
} from "#src/controller/payment/reports";

const router = Router();

// Financial Reporting & Refunds (Super Admin and Admin only)
router.get(
    "/reports/summary",
    requireAdminAuthValidation,
    requireRole("super-admin", "admin"),
    getFinancialReportSummary,
);
router.get(
    "/reports/export",
    requireAdminAuthValidation,
    requireRole("super-admin", "admin"),
    exportFinancialPayments,
);
router.patch(
    "/:id/refund",
    requireAdminAuthValidation,
    requireRole("super-admin", "admin"),
    refundPayment,
);

// Protected routes (require authentication)
router.post("/create", requireAdminAuthValidation, createPaymentRecord);
router.get(
    "/all",
    requireAdminAuthValidation,
    requireRole("super-admin", "admin"),
    getAllPayments,
);
router.post("/initialize", requireAnyAuthRoleValidation, initializePayment);
router.get("/verify", requireAnyAuthRoleValidation, verifyPayment);
router.get("/:id", requireAnyAuthRoleValidation, getPaymentById);
router.get("/", requireAnyAuthRoleValidation, getMyPayments);

// Webhook endpoint (public, but should be secured with signatures)
router.post("/webhook", handleWebhook);

export default router;
