import { IReview } from "#src/types/review.model";
import { Query, Schema, model } from "mongoose";

const reviewSchema = new Schema<IReview>(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        roomTypeId: {
            type: Schema.Types.ObjectId,
            ref: "RoomType",
        },
        serviceId: {
            type: Schema.Types.ObjectId,
            ref: "Service",
        },
        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5,
        },
        comment: {
            type: String,
            required: true,
        },
        isDeleted: {
            type: Boolean,
            default: false,
        },
    },
    { timestamps: true },
);

// Ensure review belongs to exactly ONE target (RoomType OR Service)
reviewSchema.pre("validate", function (next) {
    if (!this.roomTypeId && !this.serviceId) {
        return next(
            new Error(
                "A review must be linked to either a RoomType or a Service.",
            ),
        );
    }
    if (this.roomTypeId && this.serviceId) {
        return next(
            new Error(
                "A review cannot be linked to both a RoomType and a Service.",
            ),
        );
    }
    next();
});

// Exclude deleted reviews by default
reviewSchema.pre(/^find/, function (this: Query<any, any>, next) {
    if (this.getOptions().includeDeleted) {
        return next();
    }
    this.where({ isDeleted: { $ne: true } });
    next();
});

export default model<IReview>("Review", reviewSchema);
