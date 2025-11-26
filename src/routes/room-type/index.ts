import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
    requireRole,
} from "#src/middleware/auth";
import {
    createRoomType,
    getRoomTypes,
    updateRoomType,
} from "#src/controller/room-type";

const router = Router();

router.post(
    "/create",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    createRoomType
);

router.get("/all", getRoomTypes);

router.put(
    "/update",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    updateRoomType
);

export default router;
