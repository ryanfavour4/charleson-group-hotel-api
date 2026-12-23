import { ILostFoundClaim } from "#src/types/lost-found-claims.model";
import { Schema, model } from "mongoose";

const lostFoundClaimSchema = new Schema<ILostFoundClaim>(
    {
        itemId: {
            type: Schema.Types.ObjectId,
            ref: "LostFoundItem",
            required: true,
        },
        claimantUserId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        explanation: {
            type: String,
            required: true,
            trim: true,
        },
        supportingDetails: {
            type: String,
            trim: true,
        },
        evidenceImage: {
            type: Schema.Types.ObjectId,
            ref: "Upload",
        },
        status: {
            type: String,
            enum: ["pending", "approved", "rejected"],
            default: "pending",
        },
        decisionNote: {
            type: String,
            trim: true,
        },
        reviewedBy: {
            type: Schema.Types.ObjectId,
            ref: "Admin",
        },
        reviewedAt: {
            type: Date,
        },
    },
    { timestamps: true },
);

lostFoundClaimSchema.index({ itemId: 1, createdAt: -1 });
lostFoundClaimSchema.index({ claimantUserId: 1, createdAt: -1 });
lostFoundClaimSchema.index(
    { itemId: 1, claimantUserId: 1 },
    {
        unique: true,
        partialFilterExpression: { status: "pending" },
    },
);

export default model<ILostFoundClaim>("LostFoundClaim", lostFoundClaimSchema);
