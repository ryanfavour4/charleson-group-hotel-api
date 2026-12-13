import {
    IServiceBooking,
    IServiceBookingItemSnapshot,
    SERVICE_BOOKING_STATUSES,
    SERVICE_PAYMENT_STATUSES,
} from "#src/types/service-booking.model";
import { Query, Schema, model } from "mongoose";

const itemSnapshotSchema = new Schema<any>(
    {
        itemId: { type: Schema.Types.ObjectId, required: true },
        name: { type: String, required: true },
        category: { type: String, trim: true },
        unitPrice: { type: Number, required: true, min: 0 },
        price: { type: Number, min: 0 },
        quantity: { type: Number, required: true, min: 1 },
        total: { type: Number, required: true, min: 0 },
        subtotal: { type: Number, min: 0 },
    },
    { _id: false }
);

const serviceBookingSchema = new Schema<IServiceBooking>(
    {
        bookingReference: {
            type: String,
            required: true,
            trim: true,
        },

        service: {
            type: Schema.Types.ObjectId,
            ref: "Service",
            required: true,
        },

        user: {
            type: Schema.Types.ObjectId,
            ref: "User",
        },

        customerName: {
            type: String,
            required: true,
            trim: true,
        },

        customerEmail: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },

        customerPhone: {
            type: String,
            required: true,
            trim: true,
        },

        items: {
            type: [itemSnapshotSchema],
            default: [],
        },

        bookingDate: { type: Date },
        bookingTime: { type: String, trim: true },

        bookingDetails: {
            type: Schema.Types.Mixed,
            default: {},
        },

        specialRequests: { type: String, trim: true },

        totalAmount: {
            type: Number,
            required: true,
            min: 0,
            default: 0,
        },

        amount: {
            type: Number,
            min: 0,
            default: 0,
        },

        status: {
            type: String,
            enum: SERVICE_BOOKING_STATUSES,
            required: true,
            default: "pending",
        },

        paymentStatus: {
            type: String,
            enum: SERVICE_PAYMENT_STATUSES,
            required: true,
            default: "pending",
        },

        adminNotes: { type: String, trim: true },

        notifications: { type: Schema.Types.Mixed, default: {} },

        isDeleted: { type: Boolean, default: false },
    },
    {
        timestamps: true,
        toJSON: { virtuals: true },
        toObject: { virtuals: true },
    }
);

serviceBookingSchema.virtual("selectedItems").get(function () {
    return this.items;
});

serviceBookingSchema.virtual("serviceId").get(function () {
    return this.service;
});

// Sync amount and totalAmount
serviceBookingSchema.pre("validate", function (next) {
    if (this.totalAmount !== undefined && this.amount === undefined) {
        this.amount = this.totalAmount;
    } else if (this.amount !== undefined && this.totalAmount === undefined) {
        this.totalAmount = this.amount;
    }
    next();
});

// Exclude deleted bookings by default
serviceBookingSchema.pre(/^find/, function (this: Query<any, any>, next) {
    if (this.getOptions().includeDeleted) {
        return next();
    }
    this.where({ isDeleted: { $ne: true } });
    next();
});

serviceBookingSchema.index({ bookingReference: 1 }, { unique: true });
serviceBookingSchema.index({ service: 1 });
serviceBookingSchema.index({ service: 1, bookingDate: 1 });
serviceBookingSchema.index({ user: 1, createdAt: -1 });
serviceBookingSchema.index({ status: 1, paymentStatus: 1 });

export default model<IServiceBooking>("ServiceBooking", serviceBookingSchema);
