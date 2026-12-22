import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
    requireRole,
} from "#src/middleware/auth";
import {
    checkAvailability,
    createBooking,
    deleteBooking,
    getAllBookings,
    getAllBookingsByUser,
    getBookingById,
    getDeletedBookings,
    hardDeleteBooking,
    reassignBookingRoom,
    restoreBooking,
    updateBookingStatus,
    updateUnpaidBooking,
} from "#src/controller/booking";

const router = Router();

router.get("/check-availability", checkAvailability);

router.post("/create", requireAnyAuthRoleValidation, createBooking);

router.get(
    "/all",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getAllBookings,
);

router.get(
    "/user-bookings/:userId",
    requireAnyAuthRoleValidation,
    getAllBookingsByUser,
);

router.get("/:id", requireAnyAuthRoleValidation, getBookingById);

router.patch("/:id", requireAnyAuthRoleValidation, updateUnpaidBooking);

router.put(
    "/update/:id/status",
    requireAnyAuthRoleValidation,
    updateBookingStatus,
);

router.patch(
    "/:id/reassign-room",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    reassignBookingRoom,
);

router.delete(
    "/delete/:id",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    deleteBooking,
);

router.delete(
    "/destroy/:id",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    hardDeleteBooking,
);

router.put(
    "/delete/restore/:id",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    restoreBooking,
);

router.get(
    "/trash",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    getDeletedBookings,
);

export default router;
