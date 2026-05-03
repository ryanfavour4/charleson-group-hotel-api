import { Document, Types } from "mongoose";

export interface IChatConversation extends Document {
    bookingId: Types.ObjectId;
    guestId: Types.ObjectId;
    conciergeId: Types.ObjectId;

    lastMessage: string;
    lastMessageAt: Date | null;

    isClosed: boolean;

    createdAt: Date;
    updatedAt: Date;
}
