import { Schema, model } from "mongoose";
import { IPayment } from "#src/types/payment.model";

const paymentSchema = new Schema<IPayment>(
    {
        hotelId: { type: Schema.Types.ObjectId, ref: "Hotel", required: true },
        userId: { type: Schema.Types.ObjectId, ref: "User" },
        adminId: { type: Schema.Types.ObjectId, ref: "Admin" },

        paymentFor: {
            type: String,
            enum: ["room-booking", "service-booking"],
            default: "room-booking",
        },

        roomBookingId: {
            type: Schema.Types.ObjectId,
            ref: "Booking",
        },

        serviceBookingId: {
            type: Schema.Types.ObjectId,
            ref: "ServiceBooking",
        },

        amount: { type: Number },
        currency: { type: String, default: "NGN" },

        method: {
            type: String,
            enum: ["flutterwave", "cash"],
            default: "flutterwave",
            required: true,
        },

        status: {
            type: String,
            enum: ["pending", "successful", "failed", "cancelled", "refunded"],
            default: "pending",
        },

        reference: {
            type: String,
            required: true,
            unique: true,
        },

        paidAt: {
            type: Date,
        },

        flutterwaveRef: { type: String },

        metadata: {
            type: Schema.Types.Mixed,
        },

        notifications: {
            type: Schema.Types.Mixed,
            default: {},
        },
    },
    { timestamps: true },
);

/**
 * SAFETY RULES
 */
paymentSchema.pre("validate", function (next) {
    // must belong to ONE thing only
    const hasRoom = !!this.roomBookingId;
    const hasService = !!this.serviceBookingId;

    if (hasRoom === hasService) {
        return next(
            new Error(
                "Payment must reference either a room booking or a service booking.",
            ),
        );
    }

    // cash payments must have admin
    if (this.method === "cash" && !this.adminId) {
        return next(new Error("Cash payments must be recorded by an admin."));
    }

    next();
});

// Indexes supporting room booking payment verification, service payment checks, user payment history, and financial reporting
paymentSchema.index({ roomBookingId: 1, status: 1 });
paymentSchema.index({ serviceBookingId: 1, status: 1 });
paymentSchema.index({ userId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, paidAt: -1 });

export default model<IPayment>("Payment", paymentSchema);
