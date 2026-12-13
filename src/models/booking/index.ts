import { IBooking } from "#src/types/booking.model";
import { Query, Schema, model } from "mongoose";
import RoomType from "../room-type";

const bookingSchema = new Schema<IBooking>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User" }, // optional
        adminId: { type: Schema.Types.ObjectId, ref: "Admin" }, // optional

        roomTypeId: {
            type: Schema.Types.ObjectId,
            ref: "RoomType",
            required: true,
        },

        roomId: {
            type: Schema.Types.ObjectId,
            ref: "Room",
        },

        hotelId: {
            type: Schema.Types.ObjectId,
            ref: "Hotel",
        },

        guests: {
            type: [
                {
                    firstName: { type: String, required: true },
                    lastName: { type: String, required: true },
                    email: { type: String },
                    phoneNumber: { type: String },
                },
            ],
            default: [],
        },

        checkInDate: { type: Date, required: true },
        checkOutDate: { type: Date, required: true },

        breakfast: { type: Boolean },
        dinner: { type: Boolean },
        allInclusive: { type: Boolean },
        airportPickup: { type: Boolean },

        totalNights: { type: Number },
        numberOfGuests: { type: Number, required: true },

        amount: { type: Number },
        pricePerNight: { type: Number },

        bookingType: {
            type: String,
            enum: ["manual", "automatic"],
            required: true,
        },

        status: {
            type: String,
            enum: [
                "pending",
                "confirmed",
                "checked-in",
                "checked-out",
                "cancelled",
                "expired",
                "no-show",
                "hold",
            ],
            default: "pending",
        },

        paymentStatus: {
            type: String,
            enum: ["paid", "not-paid", "failed", "refunded"],
            default: "not-paid",
        },

        phone: { type: String },

        notes: { type: String },

        reminders: {
            type: {
                oneDayReminderSent: {
                    type: Boolean,
                    default: false,
                },
                sameDayReminderSent: {
                    type: Boolean,
                    default: false,
                },
                checkInReminderSent: {
                    type: Boolean,
                    default: false,
                },
            },
            default: {
                oneDayReminderSent: false,
                sameDayReminderSent: false,
                checkInReminderSent: false,
            },
        },

        surveySent: { type: Boolean, default: false },

        notifications: { type: Schema.Types.Mixed, default: {} },

        isDeleted: { type: Boolean, default: false },
    },
    { timestamps: true },
);

// Calculate total nights BEFORE validating
bookingSchema.pre("validate", function (next) {
    if (this.checkInDate && this.checkOutDate) {
        if (this.checkOutDate <= this.checkInDate) {
            return next(
                new Error("Check Out Date must be after Check In Date"),
            );
        }

        const diff =
            (this.checkOutDate.getTime() - this.checkInDate.getTime()) /
            (1000 * 60 * 60 * 24);

        this.totalNights = Math.max(1, Math.round(diff));
    }

    next();
});

// Calculate price and amount BEFORE validation
bookingSchema.pre("validate", async function (next) {
    try {
        const roomType = await RoomType.findById(this.roomTypeId).lean();

        if (!roomType) {
            return next(new Error("Invalid roomTypeId – room type not found"));
        }

        this.pricePerNight = roomType.basePrice;
        // this.amount = this.pricePerNight * this.totalNights;

        next();
    } catch (err) {
        next(err as any);
    }
});

// Ensure user or admin exists
bookingSchema.pre("validate", function (next) {
    if (!this.userId && !this.adminId) {
        return next(new Error("Either userId or adminId must be provided"));
    }
    next();
});

// In booking.model.ts
bookingSchema.pre(/^find/, function (this: Query<any, any>, next) {
    if (this.getOptions().includeDeleted) {
        return next();
    }

    this.where({ isDeleted: { $ne: true } });
    next();
});

// Indexes supporting room availability overlap checks, lifecycle cron jobs, and guest history
bookingSchema.index({ roomId: 1, status: 1, checkInDate: 1, checkOutDate: 1 });
bookingSchema.index({ status: 1, paymentStatus: 1, createdAt: 1 });
bookingSchema.index({ status: 1, checkInDate: 1 });
bookingSchema.index({ userId: 1, createdAt: -1 });

export default model<IBooking>("Booking", bookingSchema);
