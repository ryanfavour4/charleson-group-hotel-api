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
import { PaymentFor, PaymentMethod, PaymentStatus } from "#src/types/payment.model";
import { getOrCreateDefaultHotel } from "../hotel";
import genId from "#src/utils/nanoid";
import { buildPaymentFilterQuery } from "./reports";
import { InvalidDateRangeError } from "#src/utils/wat-date";
import {
    notifyPaymentReceipt,
    notifyRoomBookingStatus,
} from "#src/utils/booking-emails";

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

        if (amount === undefined || isNaN(Number(amount)) || Number(amount) <= 0) {
            return res.status(400).json({
                message: "Invalid payment amount. Amount must be a positive number.",
            });
        }

        if (roomBookingId && !Types.ObjectId.isValid(roomBookingId)) {
            return res.status(400).json({ message: "Invalid roomBookingId format." });
        }

        if (serviceBookingId && !Types.ObjectId.isValid(serviceBookingId)) {
            return res.status(400).json({ message: "Invalid serviceBookingId format." });
        }

        // Bounded retry (up to 2 attempts) specifically for concurrent MongoDB write conflicts
        // (e.g. if the background hold-expiry cron updates the booking at the exact same millisecond)
        const maxRetries = 2;
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            const session = await Payment.startSession();
            session.startTransaction();

            try {
                const hotel = await getOrCreateDefaultHotel();
                const reference = `CHARLESON-${Date.now()}-${genId()}`;

                // Validate booking existence & state
                let booking: any = null;
                let serviceBooking: any = null;

                if (roomBookingId) {
                    booking = await Booking.findById(roomBookingId).session(session);
                    if (!booking) {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(404).json({ message: "Room booking not found." });
                    }

                    if (booking.paymentStatus === "paid") {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(400).json({
                            message: "This booking has already been paid for.",
                        });
                    }

                    if (booking.status === "cancelled" || booking.status === "expired") {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(400).json({
                            message: `Cannot record payment for a ${booking.status} booking.`,
                        });
                    }

                    if (
                        booking.amount !== undefined &&
                        Number(booking.amount) > 0 &&
                        Number(amount) !== Number(booking.amount)
                    ) {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(400).json({
                            message: `Full payment required (expected ₦${Number(booking.amount).toLocaleString()}). Partial payments are not supported.`,
                        });
                    }

                    // Duplicate payment check
                    const existingSuccessfulPayment = await Payment.findOne({
                        roomBookingId,
                        status: "successful",
                    }).session(session);

                    if (existingSuccessfulPayment) {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(400).json({
                            message: "A successful payment has already been recorded for this booking.",
                        });
                    }
                }

                if (serviceBookingId) {
                    serviceBooking =
                        await ServiceBooking.findById(serviceBookingId).session(
                            session,
                        );

                    if (!serviceBooking) {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(404).json({ message: "Service booking not found." });
                    }

                    if (serviceBooking.paymentStatus === "paid") {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(400).json({
                            message: "This service booking has already been paid for.",
                        });
                    }

                    const expectedServiceAmount = Number(
                        serviceBooking.totalAmount ?? serviceBooking.amount ?? 0,
                    );
                    if (
                        expectedServiceAmount > 0 &&
                        Number(amount) !== expectedServiceAmount
                    ) {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(400).json({
                            message: `Full payment required (expected ₦${expectedServiceAmount.toLocaleString()}). Partial payments are not supported.`,
                        });
                    }

                    const existingServicePayment = await Payment.findOne({
                        serviceBookingId,
                        status: "successful",
                    }).session(session);

                    if (existingServicePayment) {
                        if (session.inTransaction()) await session.abortTransaction();
                        return res.status(400).json({
                            message: "A successful payment has already been recorded for this service booking.",
                        });
                    }
                }

                const isCash = method === "cash";
                const paymentStatus: PaymentStatus = isCash ? "successful" : "pending";
                const resolvedPaymentFor: PaymentFor =
                    paymentFor || (serviceBookingId ? "service-booking" : "room-booking");

                const payment = await Payment.create(
                    [
                        {
                            hotelId: hotel._id,
                            userId: booking?.userId || serviceBooking?.userId,
                            adminId,
                            paymentFor: resolvedPaymentFor,
                            roomBookingId,
                            serviceBookingId,
                            amount: Number(amount),
                            method,
                            reference,
                            metadata,
                            status: paymentStatus,
                            paidAt: isCash ? new Date() : undefined,
                        },
                    ],
                    { session },
                );

                // Update booking status if cash payment succeeds
                let bookingTransitionedToConfirmed = false;
                if (isCash) {
                    if (booking) {
                        booking.paymentStatus = "paid";

                        // If booking is pending or hold, transition to confirmed
                        if (booking.status === "pending" || booking.status === "hold") {
                            booking.status = "confirmed";
                            bookingTransitionedToConfirmed = true;
                        }
                        // Preserve operational status if already checked-in or confirmed

                        await booking.save({ session });
                    }

                    if (serviceBooking) {
                        serviceBooking.paymentStatus = "paid";
                        await serviceBooking.save({ session });
                    }
                }

                await session.commitTransaction();

                if (isCash) {
                    await notifyPaymentReceipt(String(payment[0]._id));
                    if (bookingTransitionedToConfirmed && booking) {
                        await notifyRoomBookingStatus(
                            String(booking._id),
                            "confirmed",
                        );
                    }
                }

                return res.status(201).json({
                    success: true,
                    data: payment[0],
                });
            } catch (innerErr: any) {
                if (session.inTransaction()) {
                    await session.abortTransaction().catch(() => {});
                }

                // If a transient write conflict occurred, retry once with a fresh session
                // so the latest committed booking status is read and evaluated cleanly
                const isWriteConflict =
                    innerErr?.code === 112 ||
                    innerErr?.codeName === "WriteConflict" ||
                    innerErr?.hasErrorLabel?.("TransientTransactionError");

                if (isWriteConflict && attempt < maxRetries) {
                    await new Promise((resolve) => setTimeout(resolve, 50));
                    continue;
                }

                throw innerErr;
            } finally {
                await session.endSession();
            }
        }
    } catch (err: any) {
        console.error("createPaymentRecord error:", err);
        return res.status(err.status || 500).json({
            success: false,
            message: err.message || "Failed to record payment",
        });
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
            const booking = await Booking.findById(roomBookingId).session(session);
            if (!booking) {
                if (session.inTransaction()) await session.abortTransaction();
                return res
                    .status(404)
                    .json({ message: "Room booking not found." });
            }

            if (booking.paymentStatus === "paid") {
                if (session.inTransaction()) await session.abortTransaction();
                return res.status(400).json({
                    message: "This booking has already been paid for.",
                });
            }

            if (booking.status === "cancelled" || booking.status === "expired") {
                if (session.inTransaction()) await session.abortTransaction();
                return res.status(400).json({
                    message: `Cannot initialize payment for a ${booking.status} booking.`,
                });
            }

            const existingSuccessfulPayment = await Payment.findOne({
                roomBookingId,
                status: "successful",
            }).session(session);

            if (existingSuccessfulPayment) {
                if (session.inTransaction()) await session.abortTransaction();
                return res.status(400).json({
                    message:
                        "A successful payment has already been recorded for this booking.",
                });
            }

            if (booking.amount !== amount) {
                amount = Number(booking.amount);
            }
        }

        if (serviceBookingId) {
            const serviceBooking =
                await ServiceBooking.findById(serviceBookingId).session(session);
            if (!serviceBooking) {
                if (session.inTransaction()) await session.abortTransaction();
                return res
                    .status(404)
                    .json({ message: "Service booking not found." });
            }

            if (serviceBooking.paymentStatus === "paid") {
                if (session.inTransaction()) await session.abortTransaction();
                return res.status(400).json({
                    message: "This service booking has already been paid for.",
                });
            }

            const existingSuccessfulServicePayment = await Payment.findOne({
                serviceBookingId,
                status: "successful",
            }).session(session);

            if (existingSuccessfulServicePayment) {
                if (session.inTransaction()) await session.abortTransaction();
                return res.status(400).json({
                    message:
                        "A successful payment has already been recorded for this service booking.",
                });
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
        }).session(session);
        if (!payment) throw new Error("Payment not found");

        // Idempotency check: Only verify if pending or processing
        if (!["pending", "processing"].includes(payment.status)) {
            await session.commitTransaction();
            return { success: true, data: payment, alreadyProcessed: true };
        }

        const result = await verifyFlutterwavePayment(payment.reference);

        if (result.success) {
            if (payment.roomBookingId) {
                const booking = await Booking.findById(
                    payment.roomBookingId,
                ).session(session);

                if (!booking) {
                    console.error(
                        `Booking ${payment.roomBookingId} not found during verification`,
                    );
                } else {
                    const isIneligibleStatus = ["cancelled", "expired"].includes(
                        booking.status,
                    );
                    const bookingAmount = Number(booking.amount ?? 0);
                    const paymentAmount = Number(payment.amount ?? 0);
                    const verifiedAmount = Number(result.amount ?? paymentAmount);
                    const isAmountMismatch =
                        bookingAmount > 0 &&
                        (Math.abs(paymentAmount - bookingAmount) > 0.01 ||
                            verifiedAmount + 0.01 < bookingAmount);

                    if (isIneligibleStatus || isAmountMismatch) {
                        payment.status = "failed";
                        await payment.save({ session });
                        await session.commitTransaction();
                        return {
                            success: false,
                            data: payment,
                            verified: false,
                            message: isIneligibleStatus
                                ? `Cannot settle a ${booking.status} booking.`
                                : "Payment amount does not match the current booking total.",
                        };
                    }
                }
            }

            payment.status = "successful";
            payment.paidAt = new Date();
            await payment.save({ session });

            if (payment.roomBookingId) {
                await Booking.findByIdAndUpdate(
                    payment.roomBookingId,
                    {
                        $set: {
                            paymentStatus: "paid",
                            status: "confirmed",
                        },
                    },
                    { session, new: true },
                );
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

        if (result.success) {
            await notifyPaymentReceipt(String(payment._id));
            if (payment.roomBookingId) {
                await notifyRoomBookingStatus(
                    String(payment.roomBookingId),
                    "confirmed",
                );
            }
        }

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

        const pageNum = Math.max(parseInt(page as string, 10) || 1, 1);
        const limitNum = Math.max(parseInt(limit as string, 10) || 50, 1);
        const skip = (pageNum - 1) * limitNum;

        const { filter } = await buildPaymentFilterQuery(req.query);

        const [payments, total] = await Promise.all([
            Payment.find(filter)
                .populate("userId")
                .populate("adminId")
                .populate({
                    path: "roomBookingId",
                    options: { includeDeleted: true },
                })
                .populate({
                    path: "serviceBookingId",
                    options: { includeDeleted: true },
                })
                .populate("hotelId")
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
            Payment.countDocuments(filter),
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
        if (err instanceof InvalidDateRangeError) {
            return res.status(400).json({ success: false, message: err.message });
        }
        console.error("getAllPayments error:", err);
        next(err);
    }
};
