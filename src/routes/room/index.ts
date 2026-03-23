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
    requireRole("admin", "staff", "super-admin"),
    createRoom,
);

router.get(
    "/all",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getAllRooms,
);

router.get(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getRoomById,
);

router.put(
    "/update/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateRoom,
);

router.delete(
    "/delete/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    deleteRoom,
);

export default router;
