import { Schema, model } from "mongoose";
import { IRoomTypes } from "#src/types/room-type.model";

const roomTypeSchema = new Schema<IRoomTypes>(
    {
        name: { type: String, required: true },
        description: { type: String },
        amenities: { type: [String], default: [] },
        bedType: { type: String, required: true },
        roomSize: { type: String, required: true },
        // 🔥 Reference Upload IDs instead of raw strings
        images: [{ type: Schema.Types.ObjectId, ref: "Upload", default: [] }],
        videos: [{ type: Schema.Types.ObjectId, ref: "Upload", default: [] }],
        discountPercent: { type: Number, default: 0 },
        basePrice: { type: Number, required: true },

        breakfastPrice: { type: Number },
        dinnerPrice: { type: Number },
        allInclusivePrice: { type: Number },
        airportPickupPrice: { type: Number },

        unitCount: { type: Number, min: 0, default: 0 },
        totalRooms: { type: Number, required: true, min: 0 },
        slug: { type: String, unique: true },
        maxGuests: { type: Number, required: true, min: 1 },
        isFeatured: { type: Boolean, default: false },
        addedBy: {
            type: Schema.Types.ObjectId, // points to another Admin document
            ref: "Admin",
        },
        tags: { type: [String], default: [] },
        hotelId: { type: Schema.Types.ObjectId, ref: "Hotel" },
        rating: {
            average: { type: Number, default: 0 },
            totalReviews: { type: Number, default: 0 },
        },
        likes: { type: Number, default: 0 },
        status: {
            type: String,
            enum: ["active", "inactive"],
            default: "active",
        },
        bookingAvailability: {
            type: String,
            enum: ["available", "fully-booked"],
            default: "available",
        },

        // Add these to your roomTypeSchema
        pendingPriceChange: {
            basePrice: { type: Number },
            breakfastPrice: { type: Number },
            dinnerPrice: { type: Number },
            allInclusivePrice: { type: Number },
            airportPickupPrice: { type: Number },
            discountPercent: { type: Number },
            requestedBy: { type: Schema.Types.ObjectId, ref: "Admin" },
            requestedAt: { type: Date },
            reviewedBy: { type: Schema.Types.ObjectId, ref: "Admin" },
            reviewedAt: { type: Date },
            previousBasePrice: { type: Number },
            status: {
                type: String,
                enum: ["none", "pending", "accepted", "rejected"],
                default: "none",
            },
        },
    },
    { timestamps: true },
);

// Optional: auto-generate slug from name if not provided
roomTypeSchema.pre("save", function (next) {
    if (!this.slug && this.name) {
        this.slug = this.name.toLowerCase().replace(/\s+/g, "-");
    }
    next();
});

roomTypeSchema.index({ hotelId: 1, name: 1 }, { unique: true });

export default model<IRoomTypes>("RoomType", roomTypeSchema);
