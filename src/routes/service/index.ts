import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
    requireRole,
} from "#src/middleware/auth";
import {
    addServiceItem,
    createService,
    deleteService,
    getActiveServiceBySlug,
    getActiveServices,
    getAllServicesAdmin,
    getServiceById,
    removeServiceItem,
    toggleServiceItemStatus,
    updateService,
    updateServiceItem,
    updateServiceStatus,
} from "#src/controller/service";

const router = Router();

// ========================
// Public Endpoints
// ========================
router.get("/all", getActiveServices);
router.get("/slug/:slug", getActiveServiceBySlug);

// ========================
// Admin Endpoints
// ========================
router.get(
    "/admin/all",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getAllServicesAdmin
);

router.post(
    "/create",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    createService
);
router.post(
    "/admin/create",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    createService
);

router.put(
    "/update/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateService
);
router.put(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateService
);
router.put(
    "/admin/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateService
);

router.patch(
    "/status/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceStatus
);
router.patch(
    "/admin/:id/status",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceStatus
);

router.put(
    "/status/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceStatus
);
router.put(
    "/admin/:id/status",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceStatus
);

router.delete(
    "/delete/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    deleteService
);
router.delete(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    deleteService
);
router.delete(
    "/admin/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    deleteService
);

// ========================
// Embedded Items Endpoints (Admin)
// ========================
router.post(
    "/:id/items",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    addServiceItem
);
router.post(
    "/admin/:id/items",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    addServiceItem
);

router.put(
    "/:id/items/:itemId",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceItem
);
router.put(
    "/admin/:id/items/:itemId",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceItem
);

router.patch(
    "/:id/items/:itemId/status",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    toggleServiceItemStatus
);
router.patch(
    "/admin/:id/items/:itemId/status",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    toggleServiceItemStatus
);

router.delete(
    "/:id/items/:itemId",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    removeServiceItem
);
router.delete(
    "/admin/:id/items/:itemId",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    removeServiceItem
);

// Single Service lookup (must be after /slug and /admin)
router.get("/:id", requireAnyAuthRoleValidation, getServiceById);
router.get(
    "/admin/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getServiceById
);

export default router;
