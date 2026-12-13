import { Document } from "mongoose";
import { Types } from "mongoose";

export type bookingStatusEnum =
    | "pending" // user has made reservation only, no payment or anything
    | "confirmed" // user has paid for the booking and needs to come stay
    | "checked-in" // user has clicked check-in to say he is logging in the hotel
    | "checked-out" // user has finished and has checked out of the room or hotel
    | "cancelled" // user or admin canceled for some reason
    | "expired" // the booking date has passed the user never paid
    | "no-show" // the booking date has passed the user already paid (likely may ask for refund)
    | "hold"; //  Hold expires after 24 hours After 24 hours → auto cancel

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

    breakfast: boolean;
    dinner: boolean;
    allInclusive: boolean;
    airportPickup?: boolean;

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

    status: bookingStatusEnum;

    paymentStatus: "paid" | "not-paid" | "failed" | "refunded";

    phone?: string;

    notes?: string; // any extra remark from admin or user

    reminders: {
        oneDayReminderSent: boolean;
        sameDayReminderSent: boolean;
        checkInReminderSent: boolean;
    };

    surveySent: boolean;

    notifications?: Record<string, any>;

    isDeleted: boolean;
}
