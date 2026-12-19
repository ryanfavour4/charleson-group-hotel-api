import { IUploadTypes } from "#src/types/upload.model";
import { Schema, model } from "mongoose";

const uploadSchema = new Schema<IUploadTypes>(
    {
        url: { type: String, required: true },
        publicId: { type: String, required: true },
        assetId: { type: String, required: true },
        type: { type: String, required: true },
        resourceType: {
            type: String,
            enum: ["image", "video", "raw"],
            required: true,
        },
        // 👇 THIS replaces your ownerId string
        ownerId: {
            type: Schema.Types.ObjectId,
            refPath: "ownerModel",
        },
        // 👇 tells mongoose which collection to reference
        ownerModel: {
            type: String,
            enum: ["User", "Admin"],
        },
        conversationId: {
            type: Schema.Types.ObjectId,
            ref: "ChatConversation",
        },

        uploadedAt: { type: Date, default: Date.now },
    },
    { timestamps: true }
);

// Indexes supporting owner-based asset retrieval and unique public ID lookup
uploadSchema.index({ ownerId: 1, createdAt: -1 });
uploadSchema.index({ publicId: 1 }, { unique: true });

const Upload = model<IUploadTypes>("Upload", uploadSchema);
export default Upload;
