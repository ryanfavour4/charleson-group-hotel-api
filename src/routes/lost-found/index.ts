import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAuthValidation,
    requireRole,
} from "#src/middleware/auth";
import {
    getAdminClaims,
    getAdminLostFoundItemById,
    getAdminLostFoundItems,
    getGuestLostFoundItemById,
    getGuestLostFoundItems,
    getMyClaims,
    recordFoundItem,
    reportLostItem,
    reviewLostFoundClaim,
    submitLostFoundClaim,
    updateAdminLostFoundItem,
} from "#src/controller/lost-found";

const router = Router();

// Admin & Staff routes (placed before /:id)
router.get(
    "/admin/items",
    requireAdminAuthValidation,
    requireRole("staff", "admin", "super-admin"),
    getAdminLostFoundItems,
);
router.post(
    "/admin/items",
    requireAdminAuthValidation,
    requireRole("staff", "admin", "super-admin"),
    recordFoundItem,
);
router.get(
    "/admin/items/:id",
    requireAdminAuthValidation,
    requireRole("staff", "admin", "super-admin"),
    getAdminLostFoundItemById,
);
router.patch(
    "/admin/items/:id",
    requireAdminAuthValidation,
    requireRole("staff", "admin", "super-admin"),
    updateAdminLostFoundItem,
);
router.get(
    "/admin/claims",
    requireAdminAuthValidation,
    requireRole("staff", "admin", "super-admin"),
    getAdminClaims,
);
router.patch(
    "/admin/claims/:claimId",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    reviewLostFoundClaim,
);

// Guest routes
router.get("/my-claims", requireAuthValidation, getMyClaims);
router.get("/", requireAuthValidation, getGuestLostFoundItems);
router.post("/", requireAuthValidation, reportLostItem);
router.get("/:id", requireAuthValidation, getGuestLostFoundItemById);
router.post("/:id/claim", requireAuthValidation, submitLostFoundClaim);

export default router;
