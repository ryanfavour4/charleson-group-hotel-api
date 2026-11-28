import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import {
    changeAdminPassword,
    createFirstAdmin,
    createNewAdmin,
    deleteAdmin,
    getAdminById,
    getAdminUserMe,
    getAllAdmins,
    loginAdmin,
    updateAdmin,
} from "#src/controller/admin";

const router = Router();

router.get("/", (req, res) => {
    res.send({ message: "hello admin" });
});
router.post("/create-first-admin", createFirstAdmin);
router.post("/login", loginAdmin);
router.post(
    "/create-admin",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    createNewAdmin,
);
router.get("/me", requireAdminAuthValidation, getAdminUserMe);
router.get("/all", requireAdminAuthValidation, getAllAdmins);
router.get("/:id", requireAdminAuthValidation, getAdminById);
router.put(
    "/update/:id",
    requireAdminAuthValidation,
    requireRole("staff", "admin", "super-admin"),
    updateAdmin,
);
router.post(
    "/change-password",
    requireAdminAuthValidation,
    changeAdminPassword,
);
router.delete(
    "/delete/:id",
    requireAdminAuthValidation,
    requireRole("admin", "super-admin"),
    deleteAdmin,
);

export default router;
