import { Router, Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import {
    closeConversation,
    createOrGetConversation,
    getMessages,
    listConversations,
    markConversationAsRead,
    reopenConversation,
    sendMessage,
} from "#src/controller/chat";
import {
    requireAdminAuthValidation,
    requireAnyAuthRoleValidation,
    requireRole,
} from "#src/middleware/auth";

const router = Router();

export const chatSendLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 30, // allows natural conversational bursts while preventing sustained flooding
    standardHeaders: true,
    legacyHeaders: true,
    keyGenerator: (req: Request) => {
        const user = req.user as
            | { _id?: { toString(): string }; id?: string }
            | undefined;
        const userId = user?._id?.toString() || user?.id;
        if (userId) {
            return `user:${userId}`;
        }
        const adminId = req.admin?._id?.toString();
        if (adminId) {
            return `admin:${adminId}`;
        }
        return `ip:${ipKeyGenerator(req.ip || req.socket.remoteAddress || "unknown")}`;
    },
    message: {
        message:
            "You're sending messages too quickly. Please wait a moment and try again.",
    },
});

router.post(
    "/conversation",
    requireAnyAuthRoleValidation,
    createOrGetConversation,
);
router.get(
    "/conversations",
    requireAnyAuthRoleValidation,
    listConversations,
);
router.get("/messages", requireAnyAuthRoleValidation, getMessages);
router.post("/send", requireAnyAuthRoleValidation, chatSendLimiter, sendMessage);
router.patch(
    "/conversations/:id/read",
    requireAnyAuthRoleValidation,
    markConversationAsRead,
);
router.patch(
    "/conversations/:id/close",
    requireAdminAuthValidation,
    requireRole("super-admin", "admin"),
    closeConversation,
);
router.patch(
    "/conversations/:id/reopen",
    requireAdminAuthValidation,
    requireRole("super-admin", "admin"),
    reopenConversation,
);

export default router;
