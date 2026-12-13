import { Request, Response, NextFunction } from "express";
import mongoose, { FilterQuery, Types } from "mongoose";
import Payment from "#src/models/payment";
import Booking from "#src/models/booking";
import ServiceBooking from "#src/models/service-booking";
import User from "#src/models/user";
import { IPayment, PaymentFor, PaymentMethod, PaymentStatus } from "#src/types/payment.model";
import {
    InvalidDateRangeError,
    resolveWatReportingRange,
    WAT_TIMEZONE,
    WatDateRange,
} from "#src/utils/wat-date";

const VALID_PAYMENT_STATUSES: PaymentStatus[] = [
    "pending",
    "successful",
    "failed",
    "cancelled",
    "refunded",
];

const VALID_PAYMENT_METHODS: PaymentMethod[] = ["cash", "flutterwave"];

const VALID_PAYMENT_FOR: PaymentFor[] = ["room-booking", "service-booking"];

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildEffectiveDateClause(
    range: WatDateRange,
    statusFilter?: PaymentStatus,
): FilterQuery<IPayment> {
    const paidWindow = {
        $or: [
            { paidAt: { $gte: range.startUtc, $lt: range.endUtc } },
            { paidAt: null, createdAt: { $gte: range.startUtc, $lt: range.endUtc } },
        ],
    };

    const createdWindow = {
        createdAt: { $gte: range.startUtc, $lt: range.endUtc },
    };

    if (statusFilter === "successful" || statusFilter === "refunded") {
        return paidWindow;
    }

    if (
        statusFilter === "pending" ||
        statusFilter === "failed" ||
        statusFilter === "cancelled"
    ) {
        return createdWindow;
    }

    return {
        $or: [
            {
                status: { $in: ["successful", "refunded"] },
                ...paidWindow,
            },
            {
                status: { $in: ["pending", "failed", "cancelled"] },
                ...createdWindow,
            },
        ],
    };
}

export interface ParsedPaymentFilters {
    filter: FilterQuery<IPayment>;
    range: WatDateRange | null;
}

/**
 * Builds a validated MongoDB filter query for payment listing and export endpoints.
 */
export async function buildPaymentFilterQuery(
    query: Request["query"],
): Promise<ParsedPaymentFilters> {
    const andClauses: FilterQuery<IPayment>[] = [];

    const rawStatus =
        typeof query.status === "string" ? query.status.trim().toLowerCase() : "";
    let statusFilter: PaymentStatus | undefined;
    if (rawStatus) {
        if (!VALID_PAYMENT_STATUSES.includes(rawStatus as PaymentStatus)) {
            throw new InvalidDateRangeError(
                `Invalid status "${query.status}". Expected one of: ${VALID_PAYMENT_STATUSES.join(", ")}.`,
            );
        }
        statusFilter = rawStatus as PaymentStatus;
        andClauses.push({ status: statusFilter });
    }

    const rawMethod =
        typeof query.method === "string" ? query.method.trim().toLowerCase() : "";
    if (rawMethod) {
        if (!VALID_PAYMENT_METHODS.includes(rawMethod as PaymentMethod)) {
            throw new InvalidDateRangeError(
                `Invalid method "${query.method}". Expected one of: ${VALID_PAYMENT_METHODS.join(", ")}.`,
            );
        }
        andClauses.push({ method: rawMethod as PaymentMethod });
    }

    const rawBookingType =
        typeof query.paymentFor === "string"
            ? query.paymentFor.trim().toLowerCase()
            : typeof query.bookingType === "string"
              ? query.bookingType.trim().toLowerCase()
              : "";
    if (rawBookingType) {
        const normalizedType =
            rawBookingType === "room"
                ? "room-booking"
                : rawBookingType === "service"
                  ? "service-booking"
                  : rawBookingType;

        if (!VALID_PAYMENT_FOR.includes(normalizedType as PaymentFor)) {
            throw new InvalidDateRangeError(
                `Invalid paymentFor/bookingType "${rawBookingType}". Expected one of: ${VALID_PAYMENT_FOR.join(", ")}.`,
            );
        }
        andClauses.push({ paymentFor: normalizedType as PaymentFor });
    }

    const hasDateQuery = Boolean(
        query.period || query.date || query.month || query.startDate || query.endDate,
    );
    let range: WatDateRange | null = null;
    if (hasDateQuery) {
        range = resolveWatReportingRange({
            period: typeof query.period === "string" ? query.period : undefined,
            date: typeof query.date === "string" ? query.date : undefined,
            month: typeof query.month === "string" ? query.month : undefined,
            startDate: typeof query.startDate === "string" ? query.startDate : undefined,
            endDate: typeof query.endDate === "string" ? query.endDate : undefined,
        });

        if (range) {
            andClauses.push(buildEffectiveDateClause(range, statusFilter));
        }
    }

    const rawSearch = typeof query.search === "string" ? query.search.trim() : "";
    if (rawSearch) {
        const regex = new RegExp(escapeRegex(rawSearch), "i");

        const [matchingUsers, matchingRoomBookings, matchingServiceBookings] =
            await Promise.all([
                User.find({
                    $or: [{ fullName: regex }, { email: regex }],
                })
                    .select("_id")
                    .lean(),
                Booking.find({
                    $or: [
                        { "guests.firstName": regex },
                        { "guests.lastName": regex },
                        { "guests.email": regex },
                        { phone: regex },
                    ],
                })
                    .setOptions({ includeDeleted: true })
                    .select("_id")
                    .lean(),
                ServiceBooking.find({
                    $or: [
                        { customerName: regex },
                        { customerEmail: regex },
                        { bookingReference: regex },
                    ],
                })
                    .setOptions({ includeDeleted: true })
                    .select("_id")
                    .lean(),
            ]);

        const searchOr: FilterQuery<IPayment>[] = [
            { reference: regex },
            { flutterwaveRef: regex },
            { "metadata.userFullName": regex },
            { "metadata.userEmail": regex },
            { "metadata.bookingReference": regex },
        ];

        if (matchingUsers.length > 0) {
            searchOr.push({ userId: { $in: matchingUsers.map((u) => u._id) } });
        }
        if (matchingRoomBookings.length > 0) {
            searchOr.push({
                roomBookingId: { $in: matchingRoomBookings.map((b) => b._id) },
            });
        }
        if (matchingServiceBookings.length > 0) {
            searchOr.push({
                serviceBookingId: { $in: matchingServiceBookings.map((sb) => sb._id) },
            });
        }

        andClauses.push({ $or: searchOr });
    }

    const filter: FilterQuery<IPayment> =
        andClauses.length === 0
            ? {}
            : andClauses.length === 1
              ? andClauses[0]
              : { $and: andClauses };

    return { filter, range };
}

/**
 * GET /api/v1/payments/reports/summary
 * Financial reporting summary using MongoDB aggregation on Payment.
 * Accessible to super-admin and admin only.
 */
export const getFinancialReportSummary = async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    try {
        const range = resolveWatReportingRange({
            period: typeof req.query.period === "string" ? req.query.period : undefined,
            date: typeof req.query.date === "string" ? req.query.date : undefined,
            month: typeof req.query.month === "string" ? req.query.month : undefined,
            startDate:
                typeof req.query.startDate === "string" ? req.query.startDate : undefined,
            endDate: typeof req.query.endDate === "string" ? req.query.endDate : undefined,
        });

        const pipeline: mongoose.PipelineStage[] = [
            {
                $addFields: {
                    effectiveDate: {
                        $cond: [
                            { $in: ["$status", ["successful", "refunded"]] },
                            { $ifNull: ["$paidAt", "$createdAt"] },
                            "$createdAt",
                        ],
                    },
                    normalizedAmount: { $ifNull: ["$amount", 0] },
                    normalizedPaymentFor: { $ifNull: ["$paymentFor", "room-booking"] },
                },
            },
        ];

        if (range) {
            pipeline.push({
                $match: {
                    effectiveDate: {
                        $gte: range.startUtc,
                        $lt: range.endUtc,
                    },
                },
            });
        }

        pipeline.push({
            $facet: {
                byStatus: [
                    {
                        $group: {
                            _id: "$status",
                            count: { $sum: 1 },
                            amount: { $sum: "$normalizedAmount" },
                        },
                    },
                ],
                byMethodAndStatus: [
                    {
                        $match: {
                            status: { $in: ["successful", "refunded"] },
                        },
                    },
                    {
                        $group: {
                            _id: { method: "$method", status: "$status" },
                            count: { $sum: 1 },
                            amount: { $sum: "$normalizedAmount" },
                        },
                    },
                ],
                byTypeAndStatus: [
                    {
                        $match: {
                            status: { $in: ["successful", "refunded"] },
                        },
                    },
                    {
                        $group: {
                            _id: {
                                paymentFor: "$normalizedPaymentFor",
                                status: "$status",
                            },
                            count: { $sum: 1 },
                            amount: { $sum: "$normalizedAmount" },
                        },
                    },
                ],
                timeline: [
                    {
                        $match: {
                            status: { $in: ["successful", "refunded"] },
                        },
                    },
                    {
                        $group: {
                            _id: {
                                $dateToString: {
                                    format: "%Y-%m-%d",
                                    date: "$effectiveDate",
                                    timezone: WAT_TIMEZONE,
                                },
                            },
                            successfulAmount: {
                                $sum: {
                                    $cond: [
                                        { $eq: ["$status", "successful"] },
                                        "$normalizedAmount",
                                        0,
                                    ],
                                },
                            },
                            successfulCount: {
                                $sum: {
                                    $cond: [{ $eq: ["$status", "successful"] }, 1, 0],
                                },
                            },
                            cashAmount: {
                                $sum: {
                                    $cond: [
                                        {
                                            $and: [
                                                { $eq: ["$status", "successful"] },
                                                { $eq: ["$method", "cash"] },
                                            ],
                                        },
                                        "$normalizedAmount",
                                        0,
                                    ],
                                },
                            },
                            flutterwaveAmount: {
                                $sum: {
                                    $cond: [
                                        {
                                            $and: [
                                                { $eq: ["$status", "successful"] },
                                                { $eq: ["$method", "flutterwave"] },
                                            ],
                                        },
                                        "$normalizedAmount",
                                        0,
                                    ],
                                },
                            },
                            refundedAmount: {
                                $sum: {
                                    $cond: [
                                        { $eq: ["$status", "refunded"] },
                                        "$normalizedAmount",
                                        0,
                                    ],
                                },
                            },
                            refundedCount: {
                                $sum: {
                                    $cond: [{ $eq: ["$status", "refunded"] }, 1, 0],
                                },
                            },
                        },
                    },
                    { $sort: { _id: 1 } },
                ],
            },
        });

        const [aggregated] = await Payment.aggregate(pipeline);

        const statusMap = new Map<string, { count: number; amount: number }>();
        for (const row of aggregated?.byStatus || []) {
            statusMap.set(row._id, { count: row.count, amount: row.amount });
        }

        const successfulStats = statusMap.get("successful") || { count: 0, amount: 0 };
        const refundedStats = statusMap.get("refunded") || { count: 0, amount: 0 };
        const pendingStats = statusMap.get("pending") || { count: 0, amount: 0 };
        const failedStats = statusMap.get("failed") || { count: 0, amount: 0 };
        const cancelledStats = statusMap.get("cancelled") || { count: 0, amount: 0 };

        const grossSuccessfulAmount = successfulStats.amount + refundedStats.amount;
        const grossSuccessfulCount = successfulStats.count + refundedStats.count;
        const netRetainedIncome = successfulStats.amount;

        const initBreakdown = () => ({
            amount: 0,
            count: 0,
            grossAmount: 0,
            grossCount: 0,
            refundedAmount: 0,
            refundedCount: 0,
        });

        const byMethod = {
            cash: initBreakdown(),
            flutterwave: initBreakdown(),
        };

        for (const row of aggregated?.byMethodAndStatus || []) {
            const key = row._id?.method as PaymentMethod;
            const target = byMethod[key];
            if (!target) continue;

            if (row._id?.status === "successful") {
                target.amount += row.amount;
                target.count += row.count;
            } else if (row._id?.status === "refunded") {
                target.refundedAmount += row.amount;
                target.refundedCount += row.count;
            }
            target.grossAmount = target.amount + target.refundedAmount;
            target.grossCount = target.count + target.refundedCount;
        }

        const byBookingType = {
            roomBooking: initBreakdown(),
            serviceBooking: initBreakdown(),
        };

        for (const row of aggregated?.byTypeAndStatus || []) {
            const target =
                row._id?.paymentFor === "service-booking"
                    ? byBookingType.serviceBooking
                    : byBookingType.roomBooking;

            if (row._id?.status === "successful") {
                target.amount += row.amount;
                target.count += row.count;
            } else if (row._id?.status === "refunded") {
                target.refundedAmount += row.amount;
                target.refundedCount += row.count;
            }
            target.grossAmount = target.amount + target.refundedAmount;
            target.grossCount = target.count + target.refundedCount;
        }

        const timeline = (aggregated?.timeline || []).map((row: any) => ({
            date: row._id,
            successfulAmount: row.successfulAmount,
            successfulCount: row.successfulCount,
            cashAmount: row.cashAmount,
            flutterwaveAmount: row.flutterwaveAmount,
            refundedAmount: row.refundedAmount,
            refundedCount: row.refundedCount,
            grossSuccessfulAmount: row.successfulAmount + row.refundedAmount,
        }));

        return res.status(200).json({
            success: true,
            currency: "NGN",
            timezone: WAT_TIMEZONE,
            period: range || {
                period: "all",
                timezone: WAT_TIMEZONE,
                utcOffset: "+01:00",
                startDate: null,
                endDate: null,
                startUtc: null,
                endUtc: null,
            },
            summary: {
                totalSuccessfulAmount: successfulStats.amount,
                successfulCount: successfulStats.count,
                grossSuccessfulAmount,
                grossSuccessfulCount,
                refundedAmount: refundedStats.amount,
                refundedCount: refundedStats.count,
                netRetainedIncome,
                pendingAmount: pendingStats.amount,
                pendingCount: pendingStats.count,
                failedAmount: failedStats.amount,
                failedCount: failedStats.count,
                cancelledAmount: cancelledStats.amount,
                cancelledCount: cancelledStats.count,
            },
            byMethod,
            byBookingType,
            timeline,
        });
    } catch (err: any) {
        if (err instanceof InvalidDateRangeError) {
            return res.status(400).json({ success: false, message: err.message });
        }
        console.error("getFinancialReportSummary error:", err);
        next(err);
    }
};

/**
 * GET /api/v1/payments/reports/export
 * Returns the complete filtered payment dataset (unpaginated) for financial exports.
 * Accessible to super-admin and admin only.
 */
export const exportFinancialPayments = async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    try {
        const { filter, range } = await buildPaymentFilterQuery(req.query);

        const payments = await Payment.find(filter)
            .populate("userId", "fullName email phone userId")
            .populate("adminId", "fullName email role")
            .populate({
                path: "roomBookingId",
                options: { includeDeleted: true },
                populate: { path: "roomTypeId", select: "name" },
            })
            .populate({
                path: "serviceBookingId",
                options: { includeDeleted: true },
                populate: { path: "service", select: "name category" },
            })
            .populate("hotelId", "name")
            .sort({ paidAt: -1, createdAt: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            currency: "NGN",
            timezone: WAT_TIMEZONE,
            period: range || {
                period: "all",
                timezone: WAT_TIMEZONE,
                utcOffset: "+01:00",
                startDate: null,
                endDate: null,
                startUtc: null,
                endUtc: null,
            },
            total: payments.length,
            payments,
        });
    } catch (err: any) {
        if (err instanceof InvalidDateRangeError) {
            return res.status(400).json({ success: false, message: err.message });
        }
        console.error("exportFinancialPayments error:", err);
        next(err);
    }
};

/**
 * PATCH /api/v1/payments/:id/refund
 * Records a full refund by transitioning an existing successful Payment to 'refunded'
 * and synchronizing linked room/service booking paymentStatus.
 * Accessible to super-admin and admin only.
 */
export const refundPayment = async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    const session = await Payment.startSession();
    session.startTransaction();

    try {
        const { id } = req.params;
        const { reason } = req.body || {};
        const adminId = (req.admin as any)?._id;

        if (!Types.ObjectId.isValid(id)) {
            await session.abortTransaction();
            return res.status(400).json({ success: false, message: "Invalid payment ID." });
        }

        const payment = await Payment.findById(id).session(session);
        if (!payment) {
            await session.abortTransaction();
            return res.status(404).json({ success: false, message: "Payment not found." });
        }

        if (payment.status !== "successful") {
            await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: `Cannot refund a payment with status "${payment.status}". Only successful payments can be refunded.`,
            });
        }

        payment.status = "refunded";
        payment.metadata = {
            ...(payment.metadata || {}),
            refundedAt: new Date().toISOString(),
            refundedBy: adminId?.toString(),
            ...(reason ? { refundReason: String(reason).trim() } : {}),
        };
        await payment.save({ session });

        if (payment.roomBookingId) {
            await Booking.findByIdAndUpdate(
                payment.roomBookingId,
                { $set: { paymentStatus: "refunded" } },
                { session },
            ).setOptions({ includeDeleted: true });
        }

        if (payment.serviceBookingId) {
            await ServiceBooking.findByIdAndUpdate(
                payment.serviceBookingId,
                { $set: { paymentStatus: "refunded" } },
                { session },
            ).setOptions({ includeDeleted: true });
        }

        await session.commitTransaction();

        const { notifyPaymentRefund } = await import("#src/utils/booking-emails");
        await notifyPaymentRefund(String(payment._id));

        return res.status(200).json({
            success: true,
            message: "Payment marked as refunded successfully.",
            data: payment,
        });
    } catch (err) {
        if (session.inTransaction()) {
            await session.abortTransaction().catch(() => {});
        }
        console.error("refundPayment error:", err);
        next(err);
    } finally {
        await session.endSession();
    }
};
