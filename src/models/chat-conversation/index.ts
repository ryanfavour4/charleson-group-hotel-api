import { IChatConversation } from "#src/types/chat-conversation.model";
import { Schema, model } from "mongoose";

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
            required: true,
        },
        lastMessage: {
            type: String,
            default: "",
        },
        lastMessageAt: {
            type: Date,
            default: null,
        },
        isClosed: {
            type: Boolean,
            default: false,
        },
    },
    { timestamps: true },
);

chatConversationSchema.index(
    { bookingId: 1, conciergeId: 1 },
    { unique: true },
);

export default model("ChatConversation", chatConversationSchema);
