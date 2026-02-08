import { Document, Types } from "mongoose";

export interface IServiceBooking extends Document {
    userId?: Types.ObjectId; // Optional if admin adds manually
    adminId?: Types.ObjectId; // Admin/staff booking manually
    serviceId: Types.ObjectId; // Reference to the service

    date: Date; // Day of the service
    startTime?: string; // Only for slot-based services
    endTime?: string; // Only for slot-based services

    numberOfPeople?: number; // For spa, gym, swimming
    items?: {
        itemId: Types.ObjectId; // Reference to IService.items
        quantity: number; // Number of units/persons
        price: number; // Price captured at booking time
    }[];

    amount?: number; // Total calculated amount for this booking
    status: "pending" | "confirmed" | "in-progress" | "completed" | "cancelled";

    paymentStatus: "paid" | "not-paid" | "failed";

    notes?: string; // Extra info from user or admin
}
