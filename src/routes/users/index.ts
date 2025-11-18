import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import { getAllUsers, getUserById } from "#src/controller/users";

const router = Router();

router.get(
    "/all",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    getAllUsers
);

router.get(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    getUserById
);

export default router;
