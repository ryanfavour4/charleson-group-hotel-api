import { Document, Types } from "mongoose";

export interface IUploadTypes extends Document {
    url: string;
    publicId: string;
    assetId: string;
    type: string; // "room-image" | "room-video" | "profile" | "kyc-doc" | "chat-image" | etc.
    resourceType: "image" | "video" | "raw";
    ownerModel: string;
    ownerId?: string; // optional admin/user ID
    conversationId?: Types.ObjectId;
    uploadedAt: Date;
    // _id: string;
    // createdAt: Date;
    // updatedAt: Date;
}
