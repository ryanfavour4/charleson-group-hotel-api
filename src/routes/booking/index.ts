import { Router } from "express";
import { requireAnyAuthRoleValidation } from "#src/middleware/auth";
import {
    createBooking,
    getAllBookings,
    getBookingById,
    updateBookingStatus,
} from "#src/controller/booking";

const router = Router();

router.post("/create", requireAnyAuthRoleValidation, createBooking);

router.get("/all", requireAnyAuthRoleValidation, getAllBookings);

router.get("/:id", requireAnyAuthRoleValidation, getBookingById);

router.put(
    "/update/:id/status",
    requireAnyAuthRoleValidation,
    updateBookingStatus
);

export default router;
