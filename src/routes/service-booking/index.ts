import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
    requireAuthValidation,
    requireRole,
} from "#src/middleware/auth";
import {
    getAllServiceBookings,
    getMyServiceBookingById,
    getMyServiceBookings,
    updateServiceBookingStatus,
} from "#src/controller/service-booking";

const router = Router();

router.get(
    "/admin/all",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getAllServiceBookings,
);

router.get("/me", requireAuthValidation, getMyServiceBookings);

router.get("/:id", requireAnyAuthRoleValidation, getMyServiceBookingById);

router.put(
    "/status/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceBookingStatus,
);

export default router;
