import { Document } from "mongoose";
import { Types } from "mongoose";

export interface IBooking extends Document {
    userId: Types.ObjectId;
    adminId: Types.ObjectId;
    roomTypeId: Types.ObjectId;
    roomId: Types.ObjectId;
    hotelId?: Types.ObjectId; // optional if you support multi-hotel

    checkInDate: Date;
    checkOutDate: Date;
    totalNights: number;
    numberOfGuests: number;

    amount: number; // final price for entire stay
    pricePerNight: number; // copied from room at time of booking

    // New guests array
    guests: {
        firstName: string;
        lastName: string;
        email: string; // optional
        phoneNumber: string; // optional
    }[];

    bookingType: "manual" | "automatic";

    status:
        | "pending" // created but user not paid yet
        | "confirmed" // paid and locked in
        | "checked-in"
        | "checked-out"
        | "cancelled";

    paymentStatus: "paid" | "not-paid" | "failed";

    notes?: string; // any extra remark from admin or user
}
