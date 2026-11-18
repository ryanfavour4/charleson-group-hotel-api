import { Router } from "express";
import {
    optionalAuthValidation,
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
    requireAuthValidation,
    requireRole,
} from "#src/middleware/auth";
import {
    cancelServiceBooking,
    createServiceBooking,
    getAllServiceBookingsAdmin,
    getMyServiceBookings,
    getServiceBookingById,
    updateServiceBookingAdminNotes,
    updateServiceBookingPaymentStatus,
    updateServiceBookingStatus,
} from "#src/controller/service-booking";

const router = Router();

// ========================
// Public / Customer Booking Submission
// ========================
router.post("/create", optionalAuthValidation, createServiceBooking);

// ========================
// Customer Endpoints
// ========================
router.get("/me", requireAuthValidation, getMyServiceBookings);
router.put("/cancel/:id", requireAuthValidation, cancelServiceBooking);

// ========================
// Admin Endpoints
// ========================
router.get(
    "/admin/all",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getAllServiceBookingsAdmin
);

router.put(
    "/status/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceBookingStatus
);

router.put(
    "/payment-status/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceBookingPaymentStatus
);

router.put(
    "/admin-notes/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateServiceBookingAdminNotes
);

// ========================
// Individual Booking Lookup (Owner or Admin)
// ========================
router.get("/:id", requireAnyAuthRoleValidation, getServiceBookingById);

export default router;
