import { IChatMessage } from "#src/types/chat-message.model";
import { Schema, model } from "mongoose";

const chatMessageSchema = new Schema<IChatMessage>(
    {
        conversationId: {
            type: Schema.Types.ObjectId,
            ref: "ChatConversation",
            required: true,
        },
        senderId: {
            type: Schema.Types.ObjectId,
            required: true,
            refPath: "senderModel",
        },
        senderModel: {
            type: String,
            required: true,
            enum: ["User", "Admin"],
        },
        text: {
            type: String,
            default: "",
        },
        attachments: [
            {
                uploadId: {
                    type: Schema.Types.ObjectId,
                    ref: "Upload",
                },
                type: {
                    type: String,
                    enum: ["image", "audio", "video", "file"],
                },
            },
        ],
        isDeleted: {
            type: Boolean,
            default: false,
        },
    },
    { timestamps: true },
);

chatMessageSchema.index({ conversationId: 1, createdAt: -1 });

export default model("ChatMessage", chatMessageSchema);
