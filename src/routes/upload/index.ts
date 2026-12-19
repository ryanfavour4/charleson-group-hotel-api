import { Router, Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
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

const chatImageUploadLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 30,
    standardHeaders: true,
    legacyHeaders: true,
    skip: (req: Request) => req.body?.type !== "chat-image",
    keyGenerator: (req: Request) => {
        const user = req.user as
            | { _id?: { toString(): string }; id?: string }
            | undefined;
        const userId = user?._id?.toString() || user?.id;
        if (userId) return `user:${userId}`;
        const adminId = req.admin?._id?.toString();
        if (adminId) return `admin:${adminId}`;
        return `ip:${ipKeyGenerator(req.ip || req.socket.remoteAddress || "unknown")}`;
    },
    message: {
        message:
            "You're uploading images too quickly. Please wait a moment and try again.",
    },
});

router.post(
    "/files",
    requireAnyAuthRoleValidation,
    multerMemory.array("files", 10), // accepts up to 10 files; tune as needed
    chatImageUploadLimiter,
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
