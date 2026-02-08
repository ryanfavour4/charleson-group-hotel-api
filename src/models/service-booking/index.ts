import { Schema, model } from "mongoose";
import { IServiceBooking } from "#src/types/service-booking.model";

const serviceBookingSchema = new Schema<IServiceBooking>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User" },
        adminId: { type: Schema.Types.ObjectId, ref: "Admin" },

        serviceId: {
            type: Schema.Types.ObjectId,
            ref: "Service",
            required: true,
        },

        date: {
            type: Date,
            required: true,
        },

        startTime: { type: Date }, // "14:00"
        endTime: { type: Date }, // "16:00"

        numberOfPeople: { type: Number, min: 1 },

        items: {
            type: [
                {
                    itemId: {
                        type: Schema.Types.ObjectId,
                        required: true,
                    },
                    quantity: {
                        type: Number,
                        required: true,
                        min: 1,
                    },
                    price: {
                        type: Number,
                        required: true, // snapshot price
                    },
                },
            ],
            default: [],
        },

        amount: { type: Number }, // calculated backend

        status: {
            type: String,
            enum: [
                "pending",
                "confirmed",
                "in-progress",
                "completed",
                "cancelled",
            ],
            default: "pending",
        },

        paymentStatus: {
            type: String,
            enum: ["paid", "not-paid", "failed"],
            default: "not-paid",
        },

        notes: { type: String },
    },
    { timestamps: true },
);

serviceBookingSchema.pre("validate", function (next) {
    const hasItems = Array.isArray(this.items) && this.items.length > 0;

    const hasAnyTime = !!this.startTime || !!this.endTime;

    // ❌ must have at least items OR time
    if (!hasItems && !hasAnyTime) {
        return next(new Error("Booking must include items or a service time."));
    }

    // ❌ partial time booking
    if (
        (this.startTime && !this.endTime) ||
        (!this.startTime && this.endTime)
    ) {
        return next(
            new Error("Both startTime and endTime must be provided together."),
        );
    }

    next();
});

export default model<IServiceBooking>("ServiceBooking", serviceBookingSchema);
