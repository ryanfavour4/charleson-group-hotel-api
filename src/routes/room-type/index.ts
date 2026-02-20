import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import {
    createRoomType,
    deleteRoomType,
    getRoomTypeById,
    getRoomTypes,
    updateRoomType,
} from "#src/controller/room-type";

const router = Router();

router.post(
    "/create",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    createRoomType,
);

router.get("/all", getRoomTypes);

router.get("/:id", getRoomTypeById);

router.put(
    "/update/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    updateRoomType,
);

router.delete("/delete/:id", requireAdminAuthValidation, deleteRoomType);

export default router;
