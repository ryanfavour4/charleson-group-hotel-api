import { Document, Types } from "mongoose";

export type LostFoundClaimStatus = "pending" | "approved" | "rejected";

export interface ILostFoundClaim extends Document {
    itemId: Types.ObjectId;
    claimantUserId: Types.ObjectId;
    explanation: string;
    supportingDetails?: string;
    evidenceImage?: Types.ObjectId;
    status: LostFoundClaimStatus;
    decisionNote?: string;
    reviewedBy?: Types.ObjectId;
    reviewedAt?: Date;
}
