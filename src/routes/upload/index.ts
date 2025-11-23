import { Router } from "express";
import {
    requireAdminAuthValidation,
    requireAuthValidation,
    requireRole,
} from "#src/middleware/auth";
import multerMemory from "#src/middleware/multer";
import { uploadFiles } from "#src/controller/upload";

const router = Router();

router.post(
    "/files",
    requireAuthValidation,
    multerMemory.array("files", 10), // accepts up to 10 files; tune as needed
    uploadFiles
);

router.post(
    "/files/admin",
    requireAdminAuthValidation,
    requireRole("admin"),
    multerMemory.array("files", 10), // accepts up to 10 files; tune as needed
    uploadFiles
);

export default router;
