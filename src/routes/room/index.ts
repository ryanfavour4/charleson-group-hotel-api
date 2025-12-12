import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import {
    createRoom,
    deleteRoom,
    getAllRooms,
    getRoomById,
    updateRoom,
} from "#src/controller/room";

const router = Router();

router.post(
    "/create",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    createRoom
);

router.get(
    "/all",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    getAllRooms
);

router.get(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    getRoomById
);

router.put(
    "/update/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    updateRoom
);

router.delete(
    "/delete/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    deleteRoom
);

export default router;
