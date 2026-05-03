import { Document, Types } from "mongoose";

export type SenderModel = "User" | "Admin";

export type AttachmentType = "image" | "audio" | "video" | "file";

export interface IChatAttachment {
    uploadId?: Types.ObjectId;
    type?: AttachmentType;
}

export interface IChatMessage extends Document {
    conversationId: Types.ObjectId;

    senderId: Types.ObjectId;
    senderModel: SenderModel;

    text: string;
    attachments: IChatAttachment[];

    isDeleted: boolean;

    createdAt: Date;
    updatedAt: Date;
}
