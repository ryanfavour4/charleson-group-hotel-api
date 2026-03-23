import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import {
    getServices,
    createService,
    getServiceById,
    updateService,
    disableService,
} from "#src/controller/service";

const router = Router();

router.post(
    "/create",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    createService,
);

router.get("/all", getServices);

router.get("/:id", getServiceById);

router.put(
    "/update/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    updateService,
);

router.delete(
    "/delete/:id",
    requireAdminAuthValidation,
    requireRole("admin", "staff", "super-admin"),
    disableService,
);

export default router;
