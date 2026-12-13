import { Document, Types } from "mongoose";

export type PaymentFor = "room-booking" | "service-booking";

export type PaymentMethod = "flutterwave" | "cash";

export type PaymentStatus =
    | "pending"
    | "successful"
    | "failed"
    | "cancelled"
    | "refunded";

export interface IPayment extends Document {
    hotelId: Types.ObjectId;

    userId?: Types.ObjectId; // online user payment
    adminId?: Types.ObjectId; // staff-recorded payment

    paymentFor: PaymentFor;

    roomBookingId?: Types.ObjectId;
    serviceBookingId?: Types.ObjectId;

    amount: number;
    currency: string; // "NGN"

    method: PaymentMethod;
    status: PaymentStatus;

    reference: string; // internal ref
    flutterwaveRef?: string; // external ref

    paidAt?: Date;

    metadata?: Record<string, any>;

    notifications?: Record<string, any>;
}
