import { Document } from "mongoose";
import { Types } from "mongoose";

export type LostFoundStatus =
    | "lost"
    | "found"
    | "claimed"
    | "approved"
    | "closed";

export interface ILostFoundItems extends Document {
    hotelId: string; // revert to mongo ID after v2
    createdByUser: Types.ObjectId;
    createdByAdmin: Types.ObjectId;
    title: string;
    description: string;
    image: Types.ObjectId;

    location?: string; // where do you remember it was lost/found (can be made optional)
    dateReported: Date;
    internalNotes?: string;
    closureReason?: string;
    closedBy?: Types.ObjectId;
    closedAt?: Date;

    status: LostFoundStatus;

    approvedClaimId?: Types.ObjectId;
    isActive: boolean;
}
