import { Request } from "express";
import { Types } from "mongoose";
import { deleteFromCloudinary } from "#src/configs/cloudinary";
import Booking from "#src/models/booking";
import ChatConversation from "#src/models/chat-conversation";
import ChatMessage from "#src/models/chat-message";
import Upload from "#src/models/upload";
import { IChatConversation } from "#src/types/chat-conversation.model";
import { getIO } from "#src/socket";

export type ChatActor =
    | { kind: "user"; id: string; fullName: string }
    | { kind: "admin"; id: string; role: string; fullName: string };

export const MAX_CHAT_MESSAGE_LENGTH = 2000;
export const MAX_CHAT_ATTACHMENTS = 3;

export function resolveActorFromRequest(req: Request): ChatActor | null {
    const user = req.user as
        | {
              _id?: Types.ObjectId | string;
              fullName?: string;
              firstName?: string;
              lastName?: string;
          }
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

function extractAttachmentUploadIds(
    attachments: unknown,
): { error: string } | { uploadIds: string[] } {
    if (attachments === undefined || attachments === null) {
        return { uploadIds: [] };
    }
    if (!Array.isArray(attachments)) {
        return { error: "Attachments must be an array" };
    }
    if (attachments.length > MAX_CHAT_ATTACHMENTS) {
        return {
            error: `Maximum ${MAX_CHAT_ATTACHMENTS} images allowed per message`,
        };
    }

    const uploadIds: string[] = [];
    for (const item of attachments) {
        if (typeof item === "string") {
            if (!Types.ObjectId.isValid(item)) {
                return { error: "Invalid attachment uploadId" };
            }
            uploadIds.push(item);
            continue;
        }
        if (item && typeof item === "object") {
            const entry = item as { uploadId?: unknown; type?: unknown };
            if (entry.type !== undefined && entry.type !== "image") {
                return { error: "Only image attachments are supported" };
            }
            if (
                typeof entry.uploadId !== "string" ||
                !Types.ObjectId.isValid(entry.uploadId)
            ) {
                return { error: "Invalid attachment uploadId" };
            }
            uploadIds.push(entry.uploadId);
            continue;
        }
        return { error: "Invalid attachment format" };
    }

    if (new Set(uploadIds).size !== uploadIds.length) {
        return { error: "Duplicate attachment uploadIds are not allowed" };
    }

    return { uploadIds };
}

export async function cleanupAbandonedChatUploads(
    actor: ChatActor,
    conversationId: string,
    uploadIds: string[],
): Promise<void> {
    const validIds = uploadIds.filter((id) => Types.ObjectId.isValid(id));
    if (!validIds.length || !Types.ObjectId.isValid(conversationId)) return;

    const senderModel = actor.kind === "user" ? "User" : "Admin";
    const objectIds = validIds.map((id) => new Types.ObjectId(id));

    const candidates = await Upload.find({
        _id: { $in: objectIds },
        type: "chat-image",
        ownerId: new Types.ObjectId(actor.id),
        ownerModel: senderModel,
        conversationId: new Types.ObjectId(conversationId),
    });

    for (const upload of candidates) {
        try {
            const alreadyReferenced = await ChatMessage.exists({
                "attachments.uploadId": upload._id,
            });
            if (alreadyReferenced) continue;

            const cloudRes = await deleteFromCloudinary(
                upload.publicId,
                upload.resourceType,
            );
            if (cloudRes?.result !== "ok" && cloudRes?.result !== "not_found") {
                console.error(
                    "Failed to delete abandoned chat upload from Cloudinary:",
                    String(upload._id),
                    cloudRes,
                );
                continue;
            }
            await Upload.findByIdAndDelete(upload._id);
        } catch (cleanupErr) {
            console.error(
                "Error cleaning up abandoned chat upload:",
                String(upload._id),
                cleanupErr,
            );
        }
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

    const parsedAttachments = extractAttachmentUploadIds(attachments);
    if ("error" in parsedAttachments) {
        return { status: 400, error: parsedAttachments.error };
    }
    const { uploadIds } = parsedAttachments;

    if (text !== undefined && text !== null && typeof text !== "string") {
        return { status: 400, error: "Message text must be a string" };
    }

    const sanitizedText = typeof text === "string" ? text.trim() : "";
    if (!sanitizedText && uploadIds.length === 0) {
        return {
            status: 400,
            error: "Message text or at least one image is required",
        };
    }

    if (sanitizedText.length > MAX_CHAT_MESSAGE_LENGTH) {
        await cleanupAbandonedChatUploads(actor, conversationId, uploadIds);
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
        await cleanupAbandonedChatUploads(actor, conversationId, uploadIds);
        return { status: 400, error: "Conversation is closed" };
    }

    const senderModel = actor.kind === "user" ? "User" : "Admin";
    const uploadObjectIds = uploadIds.map((id) => new Types.ObjectId(id));

    if (uploadObjectIds.length > 0) {
        const uploads = await Upload.find({
            _id: { $in: uploadObjectIds },
        }).lean();

        if (uploads.length !== uploadObjectIds.length) {
            return {
                status: 400,
                error: "One or more image attachments were not found",
            };
        }

        for (const upload of uploads) {
            if (
                upload.type !== "chat-image" ||
                upload.resourceType !== "image"
            ) {
                return {
                    status: 400,
                    error: "Only chat-image uploads can be attached",
                };
            }
            if (
                upload.ownerId?.toString() !== actor.id ||
                upload.ownerModel !== senderModel
            ) {
                return {
                    status: 403,
                    error: "You do not own one or more attached images",
                };
            }
            if (
                upload.conversationId?.toString() !==
                String(conversation._id)
            ) {
                return {
                    status: 400,
                    error: "Attached image does not belong to this conversation",
                };
            }
        }

        const alreadyUsed = await ChatMessage.exists({
            "attachments.uploadId": { $in: uploadObjectIds },
        });
        if (alreadyUsed) {
            return {
                status: 400,
                error: "One or more image attachments have already been used",
            };
        }
    }

    const attachmentDocs = uploadObjectIds.map((uploadId) => ({
        uploadId,
        type: "image" as const,
    }));

    let message;
    try {
        message = await ChatMessage.create({
            conversationId: conversation._id,
            senderId: new Types.ObjectId(actor.id),
            senderModel,
            text: sanitizedText,
            attachments: attachmentDocs,
        });

        conversation.lastMessage =
            sanitizedText ||
            (attachmentDocs.length === 1
                ? "Sent an image"
                : `Sent ${attachmentDocs.length} images`);
        conversation.lastMessageAt = message.createdAt;
        conversation.lastMessageSenderModel = senderModel;
        setActorReadTimestamp(conversation, actor, message.createdAt);
        await conversation.save();
    } catch (err) {
        await cleanupAbandonedChatUploads(actor, conversationId, uploadIds);
        throw err;
    }

    const populated = await ChatMessage.findById(message._id)
        .populate("senderId", "fullName firstName lastName avatar role")
        .populate("attachments.uploadId", "url publicId resourceType type")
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
