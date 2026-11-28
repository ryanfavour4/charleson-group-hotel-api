import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import {
    acceptRejectPriceChange,
    createRoomType,
    deleteRoomType,
    getPendingPriceRequests,
    getRoomTypeById,
    getRoomTypes,
    updateRoomType,
    updateRoomTypePriceChangeRequest,
} from "#src/controller/room-type";

const router = Router();

router.post(
    "/create",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    createRoomType,
);

router.get("/all", getRoomTypes);

router.get(
    "/pending-approvals",
    requireAdminAuthValidation,
    requireRole("super-admin"), // Only Super Admin can access this list
    getPendingPriceRequests,
);

router.get("/:id", getRoomTypeById);

router.put(
    "/update/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateRoomType,
);

router.put(
    "/update/price-request/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateRoomTypePriceChangeRequest,
);

router.patch(
    "/accept-reject-price/:id",
    requireAdminAuthValidation,
    requireRole("super-admin"), // STACK CRITICAL: Only Super Admin
    acceptRejectPriceChange,
);

router.delete(
    "/delete/:id",
    requireAdminAuthValidation,
    requireRole("super-admin"),
    deleteRoomType,
);

export default router;
