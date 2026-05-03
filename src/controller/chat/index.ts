import { RequestHandler } from "express";
import ChatConversation from "#src/models/chat-conversation";
import Booking from "#src/models/booking";
import ChatMessage from "#src/models/chat-message";

// ----------------------
// Create or Get Conversation
// ----------------------
export const createOrGetConversation: RequestHandler = async (
    req,
    res,
    next,
) => {
    try {
        const userId = (req.user as any)?._id;
        const { bookingId, conciergeId } = req.body;

        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        // 🔒 Ensure booking exists + belongs to user (IMPORTANT)
        const booking = await Booking.findById(bookingId);
        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        if (booking.userId.toString() !== userId.toString()) {
            return res.status(403).json({ message: "Not your booking" });
        }

        // Optional: enforce only active / checked-in
        // if (booking.status !== "checked-in") {
        //   return res.status(400).json({ message: "Chat not allowed" });
        // }

        // 🔍 Check if conversation already exists
        let conversation = await ChatConversation.findOne({
            bookingId,
            conciergeId,
        });

        if (!conversation) {
            conversation = await ChatConversation.create({
                bookingId,
                guestId: userId,
                conciergeId,
            });
        }

        return res.status(200).json({
            message: "Conversation ready",
            conversation,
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
        const { conversationId, page = 1, limit = 20 } = req.query;

        if (!conversationId) {
            return res.status(400).json({ message: "conversationId required" });
        }

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const [messages, total] = await Promise.all([
            ChatMessage.find({
                conversationId,
                isDeleted: { $ne: true },
            })
                .populate("senderId", "fullName avatar")
                .populate("attachments.uploadId")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),

            ChatMessage.countDocuments({
                conversationId,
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
        const user = req.user as any;
        const admin = req.admin as any;

        const senderId = user?._id || admin?._id;
        const senderModel = user ? "User" : "Admin";

        if (!senderId) {
            return res.status(401).json({ message: "Unauthorized" });
        }

        const { conversationId, text, attachments } = req.body;

        const conversation = await ChatConversation.findById(conversationId);
        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" });
        }

        if (conversation.isClosed) {
            return res.status(400).json({ message: "Conversation is closed" });
        }

        const message = await ChatMessage.create({
            conversationId,
            senderId,
            senderModel,
            text,
            attachments,
        });

        // 🔥 update conversation preview
        conversation.lastMessage = text || "Attachment";
        conversation.lastMessageAt = new Date();
        await conversation.save();

        return res.status(201).json({
            message: "Message sent",
            messageData: message,
        });
    } catch (err) {
        next(err);
    }
};
