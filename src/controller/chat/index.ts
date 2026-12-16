import { Request, RequestHandler } from "express";
import { Types } from "mongoose";
import ChatConversation from "#src/models/chat-conversation";
import ChatMessage from "#src/models/chat-message";
import { getIO } from "#src/socket";
import {
    ChatActor,
    canActorAccessConversation,
    computeUnreadCount,
    createOrGetBookingConversation,
    persistAndBroadcastMessage,
    setActorReadTimestamp,
} from "./service";

function resolveActorFromRequest(req: Request): ChatActor | null {
    const user = req.user as
        | { _id?: Types.ObjectId | string; fullName?: string; firstName?: string; lastName?: string }
        | undefined;
    if (user?._id) {
        return {
            kind: "user",
            id: String(user._id),
            fullName:
                user.fullName ||
                `${user.firstName || ""} ${user.lastName || ""}`.trim() ||
                "Guest",
        };
    }

    const admin = req.admin as
        | { _id?: Types.ObjectId | string; role?: string; fullName?: string }
        | undefined;
    if (admin?._id) {
        return {
            kind: "admin",
            id: String(admin._id),
            role: admin.role || "staff",
            fullName: admin.fullName || "Hotel Staff",
        };
    }

    return null;
}

// ----------------------
// Create or Get Conversation (one per booking)
// ----------------------
export const createOrGetConversation: RequestHandler = async (
    req,
    res,
    next,
) => {
    try {
        const actor = resolveActorFromRequest(req);
        if (!actor) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { bookingId } = req.body as { bookingId?: string };
        const result = await createOrGetBookingConversation(
            actor,
            bookingId || "",
        );

        if ("error" in result) {
            return res.status(result.status).json({ message: result.error });
        }

        const populated = await ChatConversation.findById(
            result.conversation._id,
        )
            .populate({
                path: "bookingId",
                select: "status checkInDate checkOutDate numberOfGuests roomId roomTypeId",
                populate: [
                    { path: "roomId", select: "roomNumber floor" },
                    { path: "roomTypeId", select: "name" },
                ],
            })
            .populate("guestId", "fullName email avatar")
            .lean();

        const unreadCount = await computeUnreadCount(
            actor,
            result.conversation,
        );

        return res.status(200).json({
            message: "Conversation ready",
            conversation: {
                ...(populated || result.conversation.toObject()),
                unreadCount,
            },
        });
    } catch (err) {
        next(err);
    }
};

// ----------------------
// List Conversations (Guest's own OR Shared Staff Inbox)
// ----------------------
export const listConversations: RequestHandler = async (req, res, next) => {
    try {
        const actor = resolveActorFromRequest(req);
        if (!actor) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { page = "1", limit = "20", status } = req.query as {
            page?: string;
            limit?: string;
            status?: string;
        };

        const pageNum = Math.max(parseInt(page, 10) || 1, 1);
        const limitNum = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
        const skip = (pageNum - 1) * limitNum;

        const filter: Record<string, unknown> = {};
        if (actor.kind === "user") {
            filter.guestId = new Types.ObjectId(actor.id);
        }
        if (status === "open") {
            filter.isClosed = false;
        } else if (status === "closed") {
            filter.isClosed = true;
        }

        const [conversations, total] = await Promise.all([
            ChatConversation.find(filter)
                .populate({
                    path: "bookingId",
                    select: "status checkInDate checkOutDate numberOfGuests roomId roomTypeId",
                    populate: [
                        { path: "roomId", select: "roomNumber floor" },
                        { path: "roomTypeId", select: "name" },
                    ],
                })
                .populate("guestId", "fullName email avatar")
                .populate("closedBy", "fullName role")
                .sort({ lastMessageAt: -1, updatedAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),
            ChatConversation.countDocuments(filter),
        ]);

        const withUnread = await Promise.all(
            conversations.map(async (conv) => {
                const unreadCount = await computeUnreadCount(actor, conv as never);
                return {
                    ...conv,
                    unreadCount,
                };
            }),
        );

        return res.status(200).json({
            message: "Conversations fetched",
            pagination: {
                page: pageNum,
                limit: limitNum,
                total,
                totalPages: Math.ceil(total / limitNum),
            },
            conversations: withUnread,
        });
    } catch (err) {
        next(err);
    }
};

// ----------------------
// Get Messages
// ----------------------
export const getMessages: RequestHandler = async (req, res, next) => {
    try {
        const actor = resolveActorFromRequest(req);
        if (!actor) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const {
            conversationId,
            page = "1",
            limit = "50",
        } = req.query as {
            conversationId?: string;
            page?: string;
            limit?: string;
        };

        if (!conversationId || !Types.ObjectId.isValid(conversationId)) {
            return res
                .status(400)
                .json({ message: "Valid conversationId is required" });
        }

        const conversation = await ChatConversation.findById(conversationId);
        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" });
        }

        if (!canActorAccessConversation(actor, conversation)) {
            return res.status(403).json({ message: "Forbidden" });
        }

        const pageNum = Math.max(parseInt(page, 10) || 1, 1);
        const limitNum = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
        const skip = (pageNum - 1) * limitNum;

        const [messages, total] = await Promise.all([
            ChatMessage.find({
                conversationId: conversation._id,
                isDeleted: { $ne: true },
            })
                .populate("senderId", "fullName firstName lastName avatar role")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),

            ChatMessage.countDocuments({
                conversationId: conversation._id,
                isDeleted: { $ne: true },
            }),
        ]);

        return res.status(200).json({
            message: "Messages fetched",
            pagination: {
                page: pageNum,
                limit: limitNum,
                total,
                totalPages: Math.ceil(total / limitNum),
            },
            conversation: {
                _id: conversation._id,
                bookingId: conversation.bookingId,
                guestId: conversation.guestId,
                isClosed: conversation.isClosed,
                closedAt: conversation.closedAt,
                guestLastReadAt: conversation.guestLastReadAt,
            },
            messages,
        });
    } catch (err) {
        next(err);
    }
};

// ----------------------
// Send Message
// ----------------------
export const sendMessage: RequestHandler = async (req, res, next) => {
    try {
        const actor = resolveActorFromRequest(req);
        if (!actor) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { conversationId, text, attachments } = req.body as {
            conversationId?: string;
            text?: unknown;
            attachments?: unknown;
        };

        const result = await persistAndBroadcastMessage(actor, {
            conversationId: conversationId || "",
            text,
            attachments,
        });

        if ("error" in result) {
            return res.status(result.status).json({ message: result.error });
        }

        return res.status(201).json({
            message: "Message sent",
            messageData: result.messageData,
        });
    } catch (err) {
        next(err);
    }
};

// ----------------------
// Mark Conversation As Read (for authenticated participant only)
// ----------------------
export const markConversationAsRead: RequestHandler = async (
    req,
    res,
    next,
) => {
    try {
        const actor = resolveActorFromRequest(req);
        if (!actor) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { id } = req.params;
        if (!id || !Types.ObjectId.isValid(id)) {
            return res
                .status(400)
                .json({ message: "Valid conversation id is required" });
        }

        const conversation = await ChatConversation.findById(id);
        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" });
        }

        if (!canActorAccessConversation(actor, conversation)) {
            return res.status(403).json({ message: "Forbidden" });
        }

        const readAt = new Date();
        setActorReadTimestamp(conversation, actor, readAt);
        await conversation.save();

        const io = getIO();
        if (io) {
            const readEvent = {
                conversationId: String(conversation._id),
                readerId: actor.id,
                readerKind: actor.kind,
                readAt,
            };
            io.to(`conversation:${String(conversation._id)}`).emit(
                "conversationRead",
                readEvent,
            );
            if (actor.kind === "admin") {
                io.to("staff:inbox").emit("chat:inboxUpdated", {
                    conversationId: String(conversation._id),
                });
            } else {
                io.to(`user:${String(conversation.guestId)}`).emit(
                    "chat:inboxUpdated",
                    { conversationId: String(conversation._id) },
                );
            }
        }

        return res.status(200).json({
            message: "Conversation marked as read",
            readAt,
        });
    } catch (err) {
        next(err);
    }
};

// ----------------------
// Close Conversation (Admin & Super Admin only)
// ----------------------
export const closeConversation: RequestHandler = async (req, res, next) => {
    try {
        const actor = resolveActorFromRequest(req);
        if (!actor || actor.kind !== "admin") {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { id } = req.params;
        if (!id || !Types.ObjectId.isValid(id)) {
            return res
                .status(400)
                .json({ message: "Valid conversation id is required" });
        }

        const conversation = await ChatConversation.findById(id);
        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" });
        }

        conversation.isClosed = true;
        conversation.closedAt = new Date();
        conversation.closedBy = new Types.ObjectId(actor.id);
        await conversation.save();

        const io = getIO();
        if (io) {
            const statusPayload = {
                conversationId: String(conversation._id),
                isClosed: true,
                closedAt: conversation.closedAt,
            };
            io.to(`conversation:${String(conversation._id)}`).emit(
                "conversationStatusChanged",
                statusPayload,
            );
            io.to("staff:inbox").emit("chat:inboxUpdated", statusPayload);
            io.to(`user:${String(conversation.guestId)}`).emit(
                "chat:inboxUpdated",
                statusPayload,
            );
        }

        return res.status(200).json({
            message: "Conversation closed",
            conversation,
        });
    } catch (err) {
        next(err);
    }
};

// ----------------------
// Reopen Conversation (Admin & Super Admin only)
// ----------------------
export const reopenConversation: RequestHandler = async (req, res, next) => {
    try {
        const actor = resolveActorFromRequest(req);
        if (!actor || actor.kind !== "admin") {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { id } = req.params;
        if (!id || !Types.ObjectId.isValid(id)) {
            return res
                .status(400)
                .json({ message: "Valid conversation id is required" });
        }

        const conversation = await ChatConversation.findById(id);
        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" });
        }

        conversation.isClosed = false;
        conversation.closedAt = null;
        conversation.closedBy = null;
        await conversation.save();

        const io = getIO();
        if (io) {
            const statusPayload = {
                conversationId: String(conversation._id),
                isClosed: false,
                closedAt: null,
            };
            io.to(`conversation:${String(conversation._id)}`).emit(
                "conversationStatusChanged",
                statusPayload,
            );
            io.to("staff:inbox").emit("chat:inboxUpdated", statusPayload);
            io.to(`user:${String(conversation.guestId)}`).emit(
                "chat:inboxUpdated",
                statusPayload,
            );
        }

        return res.status(200).json({
            message: "Conversation reopened",
            conversation,
        });
    } catch (err) {
        next(err);
    }
};
