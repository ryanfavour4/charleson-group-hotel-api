import { Router } from "express";
import {
    createOrGetConversation,
    getMessages,
    sendMessage,
} from "#src/controller/chat";
import { requireAnyAuthRoleValidation } from "#src/middleware/auth";

const router = Router();

router.post(
    "/conversation",
    requireAnyAuthRoleValidation,
    createOrGetConversation,
);
router.get("/messages", requireAnyAuthRoleValidation, getMessages);
router.post("/send", requireAnyAuthRoleValidation, sendMessage);

export default router;
