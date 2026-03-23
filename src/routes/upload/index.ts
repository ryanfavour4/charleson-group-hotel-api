import { Router } from "express";
import {
    requireAnyAuthRoleValidation,
    requireRole,
} from "#src/middleware/auth";
import multerMemory from "#src/middleware/multer";
import {
    deleteUploadedFile,
    getUploadedFilesById,
    uploadFiles,
} from "#src/controller/upload";

const router = Router();

router.post(
    "/files",
    requireAnyAuthRoleValidation,
    multerMemory.array("files", 10), // accepts up to 10 files; tune as needed
    uploadFiles,
);

router.get("/files/:id", requireAnyAuthRoleValidation, getUploadedFilesById);

router.delete(
    "/files/delete/:id",
    requireAnyAuthRoleValidation,
    deleteUploadedFile,
);

router.post(
    "/files/admin",
    requireAnyAuthRoleValidation,
    requireRole("admin", "super-admin"),
    multerMemory.array("files", 10), // accepts up to 10 files; tune as needed
    uploadFiles,
);

export default router;
