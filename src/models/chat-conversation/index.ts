import { IChatConversation } from "#src/types/chat-conversation.model";
import { Schema, model } from "mongoose";

const staffReadStateSchema = new Schema(
    {
        adminId: {
            type: Schema.Types.ObjectId,
            ref: "Admin",
            required: true,
        },
        lastReadAt: {
            type: Date,
            required: true,
        },
    },
    { _id: false },
);

const chatConversationSchema = new Schema<IChatConversation>(
    {
        bookingId: {
            type: Schema.Types.ObjectId,
            ref: "Booking",
            required: true,
        },
        guestId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        conciergeId: {
            type: Schema.Types.ObjectId,
            ref: "Admin",
            required: false,
            default: null,
        },
        lastMessage: {
            type: String,
            default: "",
        },
        lastMessageAt: {
            type: Date,
            default: null,
        },
        lastMessageSenderModel: {
            type: String,
            enum: ["User", "Admin"],
            default: null,
        },
        guestLastReadAt: {
            type: Date,
            default: null,
        },
        staffReadStates: {
            type: [staffReadStateSchema],
            default: [],
        },
        isClosed: {
            type: Boolean,
            default: false,
        },
        closedAt: {
            type: Date,
            default: null,
        },
        closedBy: {
            type: Schema.Types.ObjectId,
            ref: "Admin",
            default: null,
        },
    },
    { timestamps: true },
);

chatConversationSchema.index({ bookingId: 1 }, { unique: true });
chatConversationSchema.index({ guestId: 1, lastMessageAt: -1 });
chatConversationSchema.index({ lastMessageAt: -1, updatedAt: -1 });

export default model("ChatConversation", chatConversationSchema);
