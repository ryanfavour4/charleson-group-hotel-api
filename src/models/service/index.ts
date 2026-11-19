import {
    IService,
    IServiceItem,
    SERVICE_BOOKING_MODES,
    SERVICE_PRICE_UNITS,
    SERVICE_PRICING_MODES,
    SERVICE_STATUSES,
    isValidBookingPricingCombination,
} from "#src/types/service.model";
import { Schema, model } from "mongoose";

const serviceItemSchema = new Schema<IServiceItem>(
    {
        name: { type: String, required: true, trim: true },
        description: { type: String, trim: true },
        image: {
            type: Schema.Types.ObjectId,
            ref: "Upload",
        },
        price: { type: Number, min: 0 },
        isActive: { type: Boolean, default: true },
    },
    { _id: true }
);

const serviceSchema = new Schema<IService>(
    {
        name: { type: String, required: true, trim: true },
        slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
        description: { type: String, required: true },
        category: { type: String, trim: true },
        coverImage: {
            type: Schema.Types.ObjectId,
            ref: "Upload",
            required: true,
        },
        images: [
            {
                type: Schema.Types.ObjectId,
                ref: "Upload",
                default: [],
            },
        ],
        items: { type: [serviceItemSchema], default: [] },
        amenities: { type: [String], default: [] },

        status: {
            type: String,
            enum: SERVICE_STATUSES,
            required: true,
            default: "draft",
        },

        sortOrder: { type: Number, default: 0 },

        bookingMode: {
            type: String,
            enum: SERVICE_BOOKING_MODES,
            required: true,
        },

        pricingMode: {
            type: String,
            enum: SERVICE_PRICING_MODES,
            required: true,
        },

        price: { type: Number, min: 0 },
        priceUnit: {
            type: String,
            enum: SERVICE_PRICE_UNITS,
        },

        rating: {
            average: { type: Number, default: 0 },
            totalReviews: { type: Number, default: 0 },
        },

        hotelId: { type: Schema.Types.ObjectId, ref: "Hotel" },
    },
    { timestamps: true }
);

// Pre-validate hook for slug and booking/pricing rules
serviceSchema.pre("validate", function (next) {
    if (!this.slug && this.name) {
        this.slug = this.name
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }

    if (this.bookingMode && this.pricingMode) {
        if (!isValidBookingPricingCombination(this.bookingMode, this.pricingMode)) {
            return next(
                new Error(
                    `Invalid combination of bookingMode "${this.bookingMode}" and pricingMode "${this.pricingMode}".`
                )
            );
        }
    }

    if (this.pricingMode === "fixed") {
        if (typeof this.price !== "number" || this.price < 0) {
            return next(new Error("Price is required and must be >= 0 for fixed pricing mode."));
        }
        if (!this.priceUnit || !SERVICE_PRICE_UNITS.includes(this.priceUnit)) {
            return next(
                new Error(
                    `Valid priceUnit is required for fixed pricing mode (${SERVICE_PRICE_UNITS.join(", ")}).`
                )
            );
        }
    }

    next();
});

serviceSchema.index({ slug: 1 }, { unique: true });
serviceSchema.index({ status: 1, sortOrder: 1 });

export default model<IService>("Service", serviceSchema);
