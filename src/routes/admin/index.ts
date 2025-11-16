import { Router } from "express";
import { requireAdminAuthValidation } from "#src/middleware/auth";
import {
    createFirstAdmin,
    getAdminUserMe,
    loginAdmin,
} from "#src/controller/admin";

const router = Router();

router.get("/", (req, res) => {
    res.send({ message: "hello admin" });
});
router.post("/create-first-admin", createFirstAdmin);
router.post("/login", loginAdmin);
router.get("/me", requireAdminAuthValidation, getAdminUserMe);

export default router;
