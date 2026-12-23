import { ILostFoundItems } from "#src/types/lost-found-items.model";
import { Schema, model } from "mongoose";

const lostFoundItemSchema = new Schema<ILostFoundItems>(
    {
        hotelId: { type: String },
        createdByUser: { type: Schema.Types.ObjectId, ref: "User" },
        createdByAdmin: { type: Schema.Types.ObjectId, ref: "Admin" },
        title: { type: String, required: true, trim: true },
        description: { type: String, required: true, trim: true },
        image: { type: Schema.Types.ObjectId, ref: "Upload" },
        location: { type: String }, // optional internal code or uid
        dateReported: { type: Date, default: Date.now },
        internalNotes: { type: String, trim: true },
        closureReason: { type: String, trim: true },
        closedBy: { type: Schema.Types.ObjectId, ref: "Admin" },
        closedAt: { type: Date },
        status: {
            type: String,
            enum: ["lost", "found", "claimed", "approved", "closed"],
            default: "lost",
        },
        approvedClaimId: { type: Schema.Types.ObjectId, ref: "LostFoundClaim" },
        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

lostFoundItemSchema.pre("validate", function (next) {
    if (!this.createdByUser && !this.createdByAdmin) {
        return next(
            new Error(
                "Lost and Found item must be created by a User or an Admin"
            )
        );
    }
    next();
});

export default model<ILostFoundItems>("LostFoundItem", lostFoundItemSchema);
