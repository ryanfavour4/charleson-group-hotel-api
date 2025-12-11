import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import {
    getAllUsers,
    getUserById,
    reviewKyc,
    toggleUserStatus,
} from "#src/controller/user";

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

router.put(
    "/kyc/:userId/review",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    reviewKyc
);

router.put(
    "/:userId/status",
    requireAdminAuthValidation,
    requireRole("admin", "staff"),
    toggleUserStatus
);

export default router;
