import { Document, Types } from "mongoose";

export type supportTypeEnum = "contact" | "issue";

export type supportStatusEnum = "open" | "in-progress" | "resolved";

export interface ISupport extends Document {
    type: supportTypeEnum;

    name?: string;
    email: string;
    phone?: string;

    subject?: string;
    message: string;

    userId?: Types.ObjectId;
    bookingId?: Types.ObjectId;

    status: supportStatusEnum;

    createdAt: Date;
    updatedAt: Date;
}
