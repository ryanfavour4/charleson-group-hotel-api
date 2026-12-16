import { Document, Types } from "mongoose";

export interface IStaffReadState {
    adminId: Types.ObjectId;
    lastReadAt: Date;
}

export interface IChatConversation extends Document {
    bookingId: Types.ObjectId;
    guestId: Types.ObjectId;
    conciergeId?: Types.ObjectId | null;

    lastMessage: string;
    lastMessageAt: Date | null;
    lastMessageSenderModel: "User" | "Admin" | null;

    guestLastReadAt: Date | null;
    staffReadStates: IStaffReadState[];

    isClosed: boolean;
    closedAt: Date | null;
    closedBy: Types.ObjectId | null;

    createdAt: Date;
    updatedAt: Date;
}
