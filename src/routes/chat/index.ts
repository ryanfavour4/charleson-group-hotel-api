import { Router } from "express";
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
router.post("/send", requireAnyAuthRoleValidation, sendMessage);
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
