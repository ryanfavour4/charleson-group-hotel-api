import { Document } from "mongoose";

export interface IUploadTypes extends Document {
    url: string;
    publicId: string;
    assetId: string;
    type: string; // "room-image" | "room-video" | "profile" | "kyc-doc" | etc.
    resourceType: "image" | "video" | "raw";
    ownerModel: string;
    ownerId?: string; // optional admin/user ID
    uploadedAt: Date;
    // _id: string;
    // createdAt: Date;
    // updatedAt: Date;
}
