import { Document, Types } from "mongoose";

/**
 * Service Booking Lifecycle Statuses:
 * Tracks the operational delivery progress of a service reservation.
 *
 * - 'pending':
 *   Booking has been submitted by the customer/guest and is awaiting processing and staff verification.
 *
 * - 'confirmed':
 *   Hotel staff have accepted and scheduled the reservation; slot/facility/table is reserved.
 *
 * - 'completed':
 *   The service, treatment, dining experience, or facility rental has been delivered and fulfilled.
 *
 * - 'cancelled':
 *   The booking has been cancelled (either requested by customer while pending, or cancelled by management).
 */
export const SERVICE_BOOKING_STATUSES = [
    "pending",
    "confirmed",
    "completed",
    "cancelled",
] as const;
export type ServiceBookingStatus = (typeof SERVICE_BOOKING_STATUSES)[number];

/**
 * Service Booking Payment Statuses:
 * Tracks the financial settlement status of a service reservation.
 *
 * - 'pending':
 *   Payment has not yet been recorded as received (e.g., pay on arrival or unbilled).
 *
 * - 'paid':
 *   Payment has been received, verified, and recorded in the system.
 *
 * - 'refunded':
 *   Prior payment has been reversed or credited back to the customer following cancellation.
 *
 * CRITICAL ARCHITECTURAL PRINCIPLE — INDEPENDENCE:
 * Booking status and payment status are completely INDEPENDENT:
 * - A 'confirmed' booking does NOT automatically mean payment has been received (e.g. pay-at-venue).
 * - A 'paid' booking does NOT automatically imply the service has been delivered ('completed').
 * Both lifecycles must be tracked and updated independently by authorized workflows.
 */
export const SERVICE_PAYMENT_STATUSES = [
    "pending",
    "paid",
    "refunded",
] as const;
export type ServicePaymentStatus = (typeof SERVICE_PAYMENT_STATUSES)[number];

export interface IServiceBookingItemSnapshot {
    itemId: Types.ObjectId;
    name: string;
    category?: string;
    unitPrice: number;
    price?: number;
    quantity: number;
    total: number;
    subtotal?: number;
}

export interface IServiceBooking extends Document {
    _id: Types.ObjectId;
    bookingReference: string;
    service: Types.ObjectId;
    user?: Types.ObjectId;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    items: IServiceBookingItemSnapshot[];
    bookingDate?: Date;
    bookingTime?: string;
    bookingDetails: Record<string, any>;
    specialRequests?: string;
    totalAmount: number;
    amount?: number; // Compatibility alias
    status: ServiceBookingStatus;
    paymentStatus: ServicePaymentStatus;
    adminNotes?: string;
    notifications?: Record<string, any>;
    isDeleted: boolean;
    createdAt: Date;
    updatedAt: Date;
}
