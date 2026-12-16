import { Types } from "mongoose";
import Booking from "#src/models/booking";
import ChatConversation from "#src/models/chat-conversation";
import ChatMessage from "#src/models/chat-message";
import { IChatConversation } from "#src/types/chat-conversation.model";
import { getIO } from "#src/socket";

export type ChatActor =
    | { kind: "user"; id: string; fullName: string }
    | { kind: "admin"; id: string; role: string; fullName: string };

export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export function canActorAccessConversation(
    actor: ChatActor,
    conversation: Pick<IChatConversation, "guestId">,
): boolean {
    if (actor.kind === "admin") {
        return true;
    }
    return conversation.guestId.toString() === actor.id;
}

export async function computeUnreadCount(
    actor: ChatActor,
    conversation: Pick<
        IChatConversation,
        "_id" | "guestLastReadAt" | "staffReadStates"
    >,
): Promise<number> {
    if (actor.kind === "user") {
        const query: Record<string, unknown> = {
            conversationId: conversation._id,
            isDeleted: { $ne: true },
            senderModel: "Admin",
        };
        if (conversation.guestLastReadAt) {
            query.createdAt = { $gt: conversation.guestLastReadAt };
        }
        return ChatMessage.countDocuments(query);
    }

    const adminEntry = conversation.staffReadStates?.find(
        (entry) => entry.adminId.toString() === actor.id,
    );
    const query: Record<string, unknown> = {
        conversationId: conversation._id,
        isDeleted: { $ne: true },
        senderId: { $ne: new Types.ObjectId(actor.id) },
    };
    if (adminEntry?.lastReadAt) {
        query.createdAt = { $gt: adminEntry.lastReadAt };
    }
    return ChatMessage.countDocuments(query);
}

export function setActorReadTimestamp(
    conversation: IChatConversation,
    actor: ChatActor,
    timestamp: Date,
): void {
    if (actor.kind === "user") {
        conversation.guestLastReadAt = timestamp;
        return;
    }

    const existing = conversation.staffReadStates.find(
        (entry) => entry.adminId.toString() === actor.id,
    );
    if (existing) {
        existing.lastReadAt = timestamp;
    } else {
        conversation.staffReadStates.push({
            adminId: new Types.ObjectId(actor.id),
            lastReadAt: timestamp,
        });
    }
}

export async function createOrGetBookingConversation(
    actor: ChatActor,
    bookingId: string,
): Promise<
    | { status: 200; conversation: IChatConversation }
    | { status: 400 | 403 | 404; error: string }
> {
    if (!bookingId || !Types.ObjectId.isValid(bookingId)) {
        return { status: 400, error: "Valid bookingId is required" };
    }

    const booking = await Booking.findById(bookingId).select(
        "_id userId status",
    );
    if (!booking) {
        return { status: 404, error: "Booking not found" };
    }

    if (!booking.userId) {
        return {
            status: 400,
            error: "This booking has no associated guest account",
        };
    }

    if (
        actor.kind === "user" &&
        booking.userId.toString() !== actor.id
    ) {
        return { status: 403, error: "Not your booking" };
    }

    const existing = await ChatConversation.findOne({ bookingId: booking._id });
    if (existing) {
        return { status: 200, conversation: existing };
    }

    if (booking.status !== "checked-in") {
        return {
            status: 400,
            error: "Concierge chat is only available for checked-in bookings",
        };
    }

    try {
        const conversation = await ChatConversation.findOneAndUpdate(
            { bookingId: booking._id },
            {
                $setOnInsert: {
                    bookingId: booking._id,
                    guestId: booking.userId,
                    conciergeId: null,
                },
            },
            { new: true, upsert: true },
        );

        if (!conversation) {
            return { status: 404, error: "Conversation not found" };
        }
        return { status: 200, conversation };
    } catch (err: unknown) {
        const mongoCode = (err as { code?: number })?.code;
        if (mongoCode === 11000) {
            const retried = await ChatConversation.findOne({
                bookingId: booking._id,
            });
            if (retried) {
                return { status: 200, conversation: retried };
            }
        }
        throw err;
    }
}

export async function persistAndBroadcastMessage(
    actor: ChatActor,
    params: {
        conversationId: string;
        text?: unknown;
        attachments?: unknown;
    },
): Promise<
    | { status: 201; messageData: Record<string, unknown> }
    | { status: 400 | 403 | 404; error: string }
> {
    const { conversationId, text, attachments } = params;

    if (!conversationId || !Types.ObjectId.isValid(conversationId)) {
        return { status: 400, error: "Valid conversationId is required" };
    }

    if (Array.isArray(attachments) && attachments.length > 0) {
        return { status: 400, error: "Attachments are not supported" };
    }

    if (typeof text !== "string") {
        return { status: 400, error: "Message text is required" };
    }

    const sanitizedText = text.trim();
    if (!sanitizedText) {
        return { status: 400, error: "Message text cannot be empty" };
    }

    if (sanitizedText.length > MAX_CHAT_MESSAGE_LENGTH) {
        return {
            status: 400,
            error: `Message cannot exceed ${MAX_CHAT_MESSAGE_LENGTH} characters`,
        };
    }

    const conversation = await ChatConversation.findById(conversationId);
    if (!conversation) {
        return { status: 404, error: "Conversation not found" };
    }

    if (!canActorAccessConversation(actor, conversation)) {
        return { status: 403, error: "Forbidden" };
    }

    if (conversation.isClosed) {
        return { status: 400, error: "Conversation is closed" };
    }

    const senderModel = actor.kind === "user" ? "User" : "Admin";
    const message = await ChatMessage.create({
        conversationId: conversation._id,
        senderId: new Types.ObjectId(actor.id),
        senderModel,
        text: sanitizedText,
        attachments: [],
    });

    conversation.lastMessage = sanitizedText;
    conversation.lastMessageAt = message.createdAt;
    conversation.lastMessageSenderModel = senderModel;
    setActorReadTimestamp(conversation, actor, message.createdAt);
    await conversation.save();

    const populated = await ChatMessage.findById(message._id)
        .populate("senderId", "fullName firstName lastName avatar role")
        .lean();

    const messagePayload = (populated || message.toObject()) as Record<
        string,
        unknown
    >;

    const io = getIO();
    if (io) {
        const convRoom = `conversation:${String(conversation._id)}`;
        io.to(convRoom).emit("receiveMessage", messagePayload);

        const inboxEvent = {
            conversationId: String(conversation._id),
            bookingId: String(conversation.bookingId),
            lastMessage: conversation.lastMessage,
            lastMessageAt: conversation.lastMessageAt,
            lastMessageSenderModel: conversation.lastMessageSenderModel,
            senderId: actor.id,
            isClosed: conversation.isClosed,
        };
        io.to("staff:inbox").emit("chat:inboxUpdated", inboxEvent);
        io.to(`user:${String(conversation.guestId)}`).emit(
            "chat:inboxUpdated",
            inboxEvent,
        );
    }

    return { status: 201, messageData: messagePayload };
}
