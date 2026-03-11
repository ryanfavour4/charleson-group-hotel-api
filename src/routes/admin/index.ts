import { Router } from "express";
import { requireAdminAuthValidation, requireRole } from "#src/middleware/auth";
import {
    createFirstAdmin,
    createNewAdmin,
    getAdminById,
    getAdminUserMe,
    getAllAdmins,
    loginAdmin,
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
    requireRole("admin"),
    createNewAdmin,
);
router.get("/me", requireAdminAuthValidation, getAdminUserMe);
router.get("/all", requireAdminAuthValidation, getAllAdmins);
router.get("/:id", requireAdminAuthValidation, getAdminById);

export default router;
