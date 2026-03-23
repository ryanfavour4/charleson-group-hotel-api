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
    requireRole("admin", "staff", "super-admin"),
    getAllUsers,
);

router.get(
    "/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    getUserById,
);

router.put(
    "/kyc/:userId/review",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    reviewKyc,
);

router.put(
    "/:userId/status",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    toggleUserStatus,
);

export default router;
