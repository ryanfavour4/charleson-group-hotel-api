import {
    initFlutterwavePayment,
    verifyFlutterwavePayment,
} from "#src/helpers/flutterwave";
import { NextFunction, Request, RequestHandler, Response } from "express";
import Payment from "#src/models/payment";
import Booking from "#src/models/booking";
import ServiceBooking from "#src/models/service-booking";
import mongoose, { Types } from "mongoose";
import { getEnv } from "#src/utils/env";
import { IUser } from "#src/types/user.model";
import { PaymentFor, PaymentMethod } from "#src/types/payment.model";
import { getOrCreateDefaultHotel } from "../hotel";

interface ICreatePaymentRecordDTO {
    amount?: number;
    method?: PaymentMethod;
    paymentFor?: PaymentFor;
    roomBookingId?: string;
    serviceBookingId?: string;
    metadata: any;
}

interface IInitializePaymentDTO {
    amount?: number;
    method?: PaymentMethod;
    paymentFor?: PaymentFor;
    roomBookingId?: string;
    serviceBookingId?: string;
    metadata: any;
}

/**
 * Create a payment record in DB (used by admin or automated registration)
 */
export const createPaymentRecord: RequestHandler<
    unknown,
    unknown,
    ICreatePaymentRecordDTO,
    unknown
> = async (req, res, next) => {
    const session = await Payment.startSession();
    session.startTransaction();

    try {
        const adminId = (req.admin as any)?._id;

        const {
            amount,
            method,
            paymentFor,
            roomBookingId,
            serviceBookingId,
            metadata,
        } = req.body;

        if (!!roomBookingId === !!serviceBookingId) {
            return res.status(400).json({
                message:
                    "Payment must reference either a room or service booking.",
            });
        }

        const hotel = await getOrCreateDefaultHotel();
        const reference = `CHARLESON-${Date.now()}`;

        // Validate booking existence
        let booking: any = null;
        let serviceBooking: any = null;

        if (roomBookingId) {
            booking = await Booking.findById(roomBookingId).session(session);
            if (!booking) {
                throw new Error("Room booking not found.");
            }
            if (booking.paymentStatus === "paid") {
                return res.status(400).json({
                    message: "This booking has already been paid for.",
                });
            }
        }

        if (serviceBookingId) {
            serviceBooking =
                await ServiceBooking.findById(serviceBookingId).session(
                    session,
                );

            if (!serviceBooking) {
                throw new Error("Service booking not found.");
            }
            if (serviceBooking.paymentStatus === "paid") {
                return res.status(400).json({
                    message: "This service booking has already been paid for.",
                });
            }
        }

        const payment = await Payment.create(
            [
                {
                    hotelId: hotel._id,
                    userId: undefined,
                    adminId,
                    paymentFor,
                    roomBookingId,
                    serviceBookingId,
                    amount,
                    method,
                    reference,
                    metadata,
                    status: method === "cash" ? "successful" : "pending",
                },
            ],
            { session },
        );

        // 🔥 UPDATE BOOKING IF CASH (SUCCESSFUL)
        if (method === "cash") {
            if (booking) {
                booking.paymentStatus = "paid";

                // Only confirm if it was pending
                if (booking.status === "pending") {
                    booking.status = "confirmed";
                }

                await booking.save({ session });
            }

            if (serviceBooking) {
                serviceBooking.paymentStatus = "paid";
                await serviceBooking.save({ session });
            }
        }

        await session.commitTransaction();

        return res.status(201).json({
            success: true,
            data: payment[0],
        });
    } catch (err: any) {
        await session.abortTransaction();
        console.error("createPaymentRecord error:", err);
        return res.status(500).json({
            success: false,
            message: err.message,
        });
    } finally {
        session.endSession();
    }
};

/**
 * Initialize payment (calls Flutterwave if method is flutterwave)
 */
export const initializePayment: RequestHandler<
    unknown,
    unknown,
    IInitializePaymentDTO,
    unknown
> = async (req, res, next) => {
    const session = await Payment.startSession();
    session.startTransaction();

    try {
        let amount = 0;
        const userId = (req.user as any)?._id || (req.admin as any)?._id;
        const { method, roomBookingId, serviceBookingId, metadata } = req.body;

        // Prevent multiple pending payments for same booking
        // const existingPayment = await Payment.findOne({
        //     $or: [{ roomBookingId }, { serviceBookingId }],
        //     status: "pending",
        // });
        // if (existingPayment) {
        //     throw new Error("Pending payment already exists for this booking");
        // }

        const hotel = await getOrCreateDefaultHotel();
        const reference = `CHARLESON-${Date.now()}`;

        // if the room booking is exists fetch the booking with that ID and verify that booking id and the amount, also do the same for service booking id
        if (roomBookingId) {
            const booking = await Booking.findById(roomBookingId);
            if (!booking) {
                return res
                    .status(404)
                    .json({ message: "Room booking not found." });
            }
            if (booking.amount !== amount) {
                amount = Number(booking.amount);
            }
        }

        if (serviceBookingId) {
            const serviceBooking =
                await ServiceBooking.findById(serviceBookingId);
            if (!serviceBooking) {
                return res
                    .status(404)
                    .json({ message: "Service booking not found." });
            }
            if (serviceBooking.amount !== amount) {
                amount = Number(serviceBooking.amount);
            }
        }

        const payment = await Payment.create(
            [
                {
                    hotelId: hotel._id,
                    userId,
                    adminId: undefined,
                    paymentFor: roomBookingId
                        ? "room-booking"
                        : "service-booking",
                    roomBookingId,
                    serviceBookingId,
                    amount,
                    method,
                    reference,
                    metadata,
                    status: "pending",
                },
            ],
            { session },
        );

        let result: any = {};

        // Fetch user details
        const user = (await mongoose
            .model("User")
            .findById(userId)
            .lean()) as unknown as IUser;

        if (!user) throw new Error("User not found");

        if (method === "flutterwave") {
            result = await initFlutterwavePayment({
                amount,
                currency: "NGN",
                reference,
                customer: {
                    email: user.email,
                    name: user.fullName,
                    phoneNumber: user.phone,
                },
                meta: metadata,
            });

            payment[0].flutterwaveRef = result.transactionId;
            await payment[0].save({ session });
        }

        await session.commitTransaction();
        return res.json({
            success: true,
            data: { ...result, paymentId: payment[0]._id },
        });
    } catch (err: any) {
        await session.abortTransaction();
        console.error("initializePayment error:", err);
        return res.status(500).json({ success: false, message: err.message });
    } finally {
        session.endSession();
    }
};

/**
 * Internal core verification logic safe for both direct verification and webhooks
 */
export const processPaymentVerification = async (reference: string) => {
    if (!reference) {
        throw new Error("Reference is required");
    }

    const session = await Payment.startSession();
    session.startTransaction();

    try {
        const payment = await Payment.findOne({
            reference: reference as string,
        });
        if (!payment) throw new Error("Payment not found");

        // Idempotency check: Only verify if pending or processing
        if (!["pending", "processing"].includes(payment.status)) {
            await session.commitTransaction();
            return { success: true, data: payment, alreadyProcessed: true };
        }

        const result = await verifyFlutterwavePayment(payment.reference);

        if (result.success) {
            payment.status = "successful";
            payment.paidAt = new Date();
            await payment.save({ session });

            // 1. Use the imported models directly instead of mongoose.model()
            // 2. Wrap in a check to ensure IDs exist
            if (payment.roomBookingId) {
                const updatedBooking = await Booking.findByIdAndUpdate(
                    payment.roomBookingId,
                    {
                        $set: {
                            paymentStatus: "paid",
                            status: "confirmed",
                        },
                    },
                    { session, new: true }, // 'new: true' helps verify the update worked
                );

                if (!updatedBooking) {
                    console.error(
                        `Booking ${payment.roomBookingId} not found during verification`,
                    );
                }
            }

            if (payment.serviceBookingId) {
                await ServiceBooking.findByIdAndUpdate(
                    payment.serviceBookingId,
                    { $set: { paymentStatus: "paid" } },
                    { session },
                );
            }
        } else {
            // Failed verification: do not mark booking as paid
            payment.status = "failed";
            await payment.save({ session });
        }

        await session.commitTransaction();
        return { success: true, data: payment, verified: result.success };
    } catch (err: any) {
        await session.abortTransaction();
        console.error("processPaymentVerification error:", err);
        throw err;
    } finally {
        session.endSession();
    }
};

/**
 * Verify payment (called after webhook or manual check)
 */
export const verifyPayment = async (req: Request, res: Response) => {
    try {
        const { reference } = req.query;
        if (!reference)
            return res.status(400).json({ message: "Reference is required" });

        const result = await processPaymentVerification(reference as string);
        return res.json(result);
    } catch (err: any) {
        console.error("verifyPayment error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/**
 * Handle Flutterwave webhook
 */
export const handleWebhook = async (req: Request, res: Response) => {
    console.log("HITS WEB HOOK");
    try {
        const signature = req.headers["verif-hash"] as string;
        let secret: string | undefined;
        try {
            secret = getEnv("FLUTTERWAVE_WEBHOOK_SECRET_HASH");
        } catch {
            secret = undefined;
        }

        if (secret && signature !== secret) {
            return res
                .status(401)
                .json({ status: "error", message: "Invalid signature" });
        }

        const { event, data } = req.body || {};
        const reference = data?.tx_ref || data?.reference;

        if (
            ["charge.completed", "payment.completed"].includes(event) &&
            reference
        ) {
            try {
                await processPaymentVerification(reference);
            } catch (verifyError) {
                console.error(
                    "Webhook verification processing error:",
                    verifyError,
                );
            }
        }

        return res.status(200).json({ status: "success" });
    } catch (err: any) {
        console.error("Webhook error:", err);
        return res.status(500).json({ status: "error", message: err.message });
    }
};

/**
 * Get user's payments
 */
export const getMyPayments = async (req: Request, res: Response) => {
    try {
        const userId = (req.user as any)?._id || (req.admin as any)?._id;
        const page = Number(req.query.page) || 1;
        const limit = Number(req.query.limit) || 10;
        const skip = (page - 1) * limit;

        const [payments, total] = await Promise.all([
            Payment.find({ userId })
                .sort({ createdAt: -1 })
                .populate("roomBookingId")
                .populate("hotelId")
                .populate("serviceBookingId")
                .skip(skip)
                .limit(limit),
            Payment.countDocuments({ userId }),
        ]);

        return res.json({
            success: true,
            data: payments,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    } catch (err: any) {
        console.error("getMyPayments error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/**
 * Get a single payment by ID
 */
export const getPaymentById = async (req: Request, res: Response) => {
    try {
        const payment = await Payment.findById(req.params.id);
        if (!payment)
            return res.status(404).json({ message: "Payment not found" });
        return res.json({ success: true, data: payment });
    } catch (err: any) {
        console.error("getPaymentById error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/**
 * Get all payments
 */
export const getAllPayments = async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    try {
        let { page = 1, limit = 50 } = req.query;

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const [payments, total] = await Promise.all([
            Payment.find()
                .populate("userId")
                .populate("adminId")
                .populate("roomBookingId")
                .populate("serviceBookingId")
                .populate("hotelId")
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
            Payment.countDocuments(),
        ]);

        return res.status(200).json({
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord: total,
                totalPages: Math.ceil(total / limitNum),
            },
            message: "Payments retrieved successfully",
            payments,
        });
    } catch (err: any) {
        console.error("getPaymentById error:", err);
        next(err);
    }
};
