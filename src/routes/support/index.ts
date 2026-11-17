import { Router } from "express";
import {
    createContactRequest,
    createIssueRequest,
    getSingleSupportRequest,
    getSupportRequests,
    updateSupportStatus,
} from "#src/controller/support";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";

const router = Router();

router.post("/contact", createContactRequest);
router.post("/create", createContactRequest); // Alias for POST /api/v1/support/create
router.post("/issue", createIssueRequest);
router.get(
    "/",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getSupportRequests,
);
router.get(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getSingleSupportRequest,
);
router.patch(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateSupportStatus,
);

export default router;
