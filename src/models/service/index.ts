import { IService } from "#src/types/service.model";
import { Schema, model } from "mongoose";

const serviceSchema = new Schema<IService>(
    {
        hotelId: { type: Schema.Types.ObjectId, ref: "Hotel", required: true },

        serviceType: {
            type: String,
            enum: [
                "bar",
                "board-room",
                "gym",
                "restaurant",
                "relaxation-center",
                "spa",
                "swimming",
            ],
            required: true,
        },

        name: { type: String, required: true },
        description: { type: String },

        image: { type: Schema.Types.ObjectId, ref: "Upload", required: true },

        maxCapacity: { type: Number },
        deliverable: { type: Boolean },

        pricePerHour: { type: Number },
        pricePerDay: { type: Number },

        items: {
            type: [
                {
                    name: { type: String, required: true },
                    description: { type: String },
                    price: { type: Number, required: true },
                    image: { type: Schema.Types.ObjectId, ref: "Upload" },
                    category: { type: String },
                },
            ],
            default: [],
        },

        reviews: {
            type: [
                {
                    userId: { type: Schema.Types.ObjectId, ref: "User" },
                    rating: { type: Number, required: true },
                    comment: { type: String, required: true },
                    date: { type: Date, default: Date.now },
                },
            ],
            default: [],
        },

        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

/**
 * VALIDATION: enforce pricing rules
 */
serviceSchema.pre("validate", function (next) {
    const hasTimePrice = !!this.pricePerHour || !!this.pricePerDay;
    const hasItems = Array.isArray(this.items) && this.items.length > 0;

    // ❌ both present → invalid
    if (hasTimePrice && hasItems) {
        return next(
            new Error(
                "Service cannot have both time-based pricing and items. Choose one."
            )
        );
    }

    // ❌ none present → invalid
    if (!hasTimePrice && !hasItems) {
        return next(
            new Error("Service must have either time-based pricing or items.")
        );
    }

    next();
});

serviceSchema.index({ hotelId: 1, name: 1 }, { unique: true });

export default model<IService>("Service", serviceSchema);
