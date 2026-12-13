import { RequestHandler } from "express";
import mongoose, { Types } from "mongoose";
import Service from "#src/models/service";
import ServiceBooking from "#src/models/service-booking";
import Payment from "#src/models/payment";
import { getOrCreateDefaultHotel } from "#src/controller/hotel";
import genId from "#src/utils/nanoid";
import {
    SERVICE_BOOKING_STATUSES,
    SERVICE_PAYMENT_STATUSES,
} from "#src/types/service-booking.model";

// ----------------------
// Create Service Booking (Public / Customer / Guest)
// ----------------------
export const createServiceBooking: RequestHandler = async (req, res, next) => {
    try {
        const {
            serviceId,
            service: altServiceId,
            customerName,
            customerEmail,
            customerPhone,
            items = [],
            bookingDate,
            bookingTime,
            bookingDetails = {},
            specialRequests,
        } = req.body;

        const effectiveServiceId = serviceId || altServiceId;

        // 1. Validate service ID
        if (!effectiveServiceId || !mongoose.isValidObjectId(effectiveServiceId)) {
            return res.status(400).json({ message: "A valid service ID is required." });
        }

        // 2. Fetch service and verify active status
        const service = await Service.findById(effectiveServiceId);
        if (!service) {
            return res.status(404).json({ message: "Service not found." });
        }

        if (service.status !== "active") {
            return res.status(400).json({
                message: `Service "${service.name}" is currently ${service.status} and cannot be booked.`,
            });
        }

        // 3. Validate customer contact info
        if (!customerName || typeof customerName !== "string" || !customerName.trim()) {
            return res.status(400).json({ message: "Customer name is required." });
        }

        if (!customerEmail || typeof customerEmail !== "string" || !customerEmail.includes("@")) {
            return res.status(400).json({ message: "A valid customer email is required." });
        }

        if (!customerPhone || typeof customerPhone !== "string" || !customerPhone.trim()) {
            return res.status(400).json({ message: "Customer phone number is required." });
        }

        // 4. Calculate prices on the backend (ignore any user-submitted price or total)
        let totalAmount = 0;
        const itemSnapshots: any[] = [];
        const candidateItems = (Array.isArray(items) && items.length > 0)
            ? items
            : (Array.isArray(req.body.selectedItems) ? req.body.selectedItems : []);

        // Mode A: item_selection + per_item
        if (service.bookingMode === "item_selection" && service.pricingMode === "per_item") {
            if (!Array.isArray(candidateItems) || candidateItems.length === 0) {
                return res.status(400).json({
                    message: "At least one item must be selected for item_selection services.",
                });
            }

            const serviceItemMap = new Map<string, any>(
                (service.items || []).map((i: any) => [i._id.toString(), i])
            );

            for (const submittedItem of candidateItems) {
                const targetId = (submittedItem.itemId || submittedItem._id || submittedItem.id)?.toString();
                if (!targetId || !serviceItemMap.has(targetId)) {
                    return res.status(400).json({
                        message: `Invalid item selected (ID: ${targetId || "unknown"}).`,
                    });
                }

                const serviceItem = serviceItemMap.get(targetId);

                if (!serviceItem.isActive) {
                    return res.status(400).json({
                        message: `Item "${serviceItem.name}" is currently inactive and cannot be booked.`,
                    });
                }

                const rawQty = parseInt(submittedItem.quantity, 10);
                if (isNaN(rawQty) || rawQty <= 0) {
                    return res.status(400).json({
                        message: `Quantity for item "${serviceItem.name}" must be a positive integer greater than 0.`,
                    });
                }
                const quantity = rawQty;
                const unitPrice = typeof serviceItem.price === "number" ? serviceItem.price : 0;
                const itemTotal = unitPrice * quantity;

                itemSnapshots.push({
                    itemId: serviceItem._id,
                    name: serviceItem.name,
                    category: serviceItem.category,
                    unitPrice,
                    price: unitPrice,
                    quantity,
                    total: itemTotal,
                    subtotal: itemTotal,
                });

                totalAmount += itemTotal;
            }
        }

        // Mode B: fixed pricing
        else if (service.pricingMode === "fixed") {
            if (candidateItems.length > 0) {
                return res.status(400).json({
                    message: "Item selection is not supported for fixed pricing services.",
                });
            }

            const basePrice = service.price || 0;

            if (service.priceUnit === "per_day") {
                const startDateStr = bookingDetails.startDate || bookingDate;
                const endDateStr = bookingDetails.endDate;

                if (!startDateStr || !endDateStr) {
                    return res.status(400).json({
                        message: "Start date and end date are required for per_day facility bookings.",
                    });
                }

                const start = new Date(startDateStr);
                const end = new Date(endDateStr);

                if (isNaN(start.getTime()) || isNaN(end.getTime())) {
                    return res.status(400).json({ message: "Invalid start date or end date format." });
                }

                if (end < start) {
                    return res.status(400).json({
                        message: "Invalid date range: end date cannot be earlier than start date.",
                    });
                }

                // Explicit inclusive calendar day calculation
                const startMidnight = new Date(start.getFullYear(), start.getMonth(), start.getDate());
                const endMidnight = new Date(end.getFullYear(), end.getMonth(), end.getDate());
                const diffMs = endMidnight.getTime() - startMidnight.getTime();
                const calendarDays = Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1;

                bookingDetails.calendarDays = calendarDays;
                totalAmount = basePrice * calendarDays;
            } else if (service.priceUnit === "per_hour") {
                let hours = parseInt(bookingDetails.durationHours || bookingDetails.hours || bookingDetails.duration, 10);
                if (isNaN(hours) && bookingDetails.startTime && bookingDetails.endTime) {
                    const [startH] = bookingDetails.startTime.split(":").map(Number);
                    const [endH] = bookingDetails.endTime.split(":").map(Number);
                    if (!isNaN(startH) && !isNaN(endH) && endH > startH) {
                        hours = endH - startH;
                    }
                }
                hours = hours || 1;
                if (hours < 1) {
                    return res.status(400).json({ message: "Duration in hours must be at least 1." });
                }
                bookingDetails.durationHours = hours;
                totalAmount = basePrice * hours;
            } else if (service.priceUnit === "per_person") {
                const guests = parseInt(bookingDetails.numberOfGuests || bookingDetails.guests || req.body.numberOfGuests, 10) || 1;
                if (guests < 1) {
                    return res.status(400).json({ message: "Number of guests must be at least 1." });
                }
                bookingDetails.numberOfGuests = guests;
                totalAmount = basePrice * guests;
            } else {
                // per_booking
                totalAmount = basePrice;
            }
        }

        // Mode C: enquiry pricing
        else if (service.pricingMode === "enquiry") {
            totalAmount = 0; // Confirmed later by hotel staff
        }

        // 5. Generate unique booking reference
        let bookingReference = "";
        let isUnique = false;
        let attempts = 0;

        while (!isUnique && attempts < 10) {
            attempts++;
            const yearMonth = `${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, "0")}`;
            bookingReference = `SBK-${yearMonth}-${genId().slice(0, 6).toUpperCase()}`;
            const existing = await ServiceBooking.findOne({ bookingReference });
            if (!existing) {
                isUnique = true;
            }
        }

        // 6. User association (if authenticated)
        const authenticatedUserId = (req as any).user?._id;

        // 7. Persist Service Booking
        const booking = await ServiceBooking.create({
            bookingReference,
            service: service._id,
            user: authenticatedUserId || undefined,
            customerName: customerName.trim(),
            customerEmail: customerEmail.trim().toLowerCase(),
            customerPhone: customerPhone.trim(),
            items: itemSnapshots,
            bookingDate: bookingDate ? new Date(bookingDate) : undefined,
            bookingTime: bookingTime ? String(bookingTime).trim() : undefined,
            bookingDetails,
            specialRequests: specialRequests ? String(specialRequests).trim() : undefined,
            totalAmount,
            amount: totalAmount,
            status: "pending",
            paymentStatus: "pending",
        });

        const populated = await booking.populate([
            { path: "service" },
            { path: "user", select: "fullName email phone" },
        ]);

        const { notifyServiceBookingStatus } = await import(
            "#src/utils/booking-emails"
        );
        await notifyServiceBookingStatus(booking._id.toString(), "pending");

        return res.status(201).json({
            message: "Service booking submitted successfully",
            booking: populated,
            data: populated,
        });
    } catch (error) {
        console.error("CREATE SERVICE BOOKING ERROR:", error);
        next(error);
    }
};

// ----------------------
// Get All Service Bookings (Admin)
// ----------------------
export const getAllServiceBookingsAdmin: RequestHandler = async (req, res, next) => {
    try {
        const {
            page = 1,
            limit = 50,
            status,
            paymentStatus,
            serviceId,
            date,
            search,
        } = req.query;

        const query: any = {};

        if (status) query.status = status;
        if (paymentStatus) query.paymentStatus = paymentStatus;
        if (serviceId && Types.ObjectId.isValid(serviceId as string)) {
            query.service = serviceId;
        }

        if (date) {
            const targetDate = new Date(date as string);
            if (!isNaN(targetDate.getTime())) {
                const nextDay = new Date(targetDate);
                nextDay.setDate(nextDay.getDate() + 1);
                query.bookingDate = { $gte: targetDate, $lt: nextDay };
            }
        }

        if (search) {
            const regex = new RegExp(search as string, "i");
            query.$or = [
                { bookingReference: regex },
                { customerName: regex },
                { customerEmail: regex },
                { customerPhone: regex },
            ];
        }

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const [bookings, total] = await Promise.all([
            ServiceBooking.find(query)
                .populate("service")
                .populate("user", "fullName email phone")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),
            ServiceBooking.countDocuments(query),
        ]);

        return res.status(200).json({
            message: "Service bookings fetched successfully",
            bookings,
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord: total,
                totalPages: Math.ceil(total / limitNum),
            },
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Get My Service Bookings (Customer)
// ----------------------
export const getMyServiceBookings: RequestHandler = async (req, res, next) => {
    try {
        const userId = (req as any).user?._id;

        if (!userId) {
            return res.status(401).json({ message: "Authentication required to view your bookings." });
        }

        const bookings = await ServiceBooking.find({ user: userId })
            .populate("service")
            .sort({ createdAt: -1 })
            .lean();

        return res.status(200).json({
            message: "Your service bookings fetched successfully",
            bookings,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Get Service Booking by ID (Admin or Owner)
// ----------------------
export const getServiceBookingById: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const currentUserId = (req as any).user?._id?.toString();
        const isAdmin = Boolean((req as any).admin);

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID." });
        }

        const booking = await ServiceBooking.findById(id)
            .populate("service")
            .populate("user", "fullName email phone");

        if (!booking) {
            return res.status(404).json({ message: "Service booking not found." });
        }

        // Ownership check: if ordinary user, verify ownership
        if (!isAdmin) {
            const bookingUserId = booking.user ? booking.user._id?.toString() || booking.user.toString() : null;
            if (!currentUserId || bookingUserId !== currentUserId) {
                return res.status(403).json({
                    message: "Access forbidden: You do not have permission to view this booking.",
                });
            }
        }

        return res.status(200).json({
            message: "Service booking fetched successfully",
            booking,
            data: booking,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Update Service Booking Status (Admin)
// ----------------------
export const updateServiceBookingStatus: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID." });
        }

        if (!status || !SERVICE_BOOKING_STATUSES.includes(status)) {
            return res.status(400).json({
                message: `Status is required and must be one of: ${SERVICE_BOOKING_STATUSES.join(", ")}`,
            });
        }

        const booking = await ServiceBooking.findByIdAndUpdate(
            id,
            { $set: { status } },
            { new: true, runValidators: true }
        )
            .populate("service")
            .populate("user", "fullName email phone");

        if (!booking) {
            return res.status(404).json({ message: "Service booking not found." });
        }

        if (status === "confirmed") {
            const { notifyServiceBookingStatus } = await import(
                "#src/utils/booking-emails"
            );
            await notifyServiceBookingStatus(booking._id.toString(), "confirmed");
        } else if (status === "cancelled") {
            const { notifyServiceBookingCancellation } = await import(
                "#src/utils/booking-emails"
            );
            await notifyServiceBookingCancellation(booking._id.toString());
        }

        return res.status(200).json({
            message: `Booking status updated to ${status}`,
            booking,
            data: booking,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Update Service Booking Payment Status (Admin)
// ----------------------
export const updateServiceBookingPaymentStatus: RequestHandler = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { id } = req.params;
        const { paymentStatus, method } = req.body;
        const adminId = (req as any).admin?._id;

        if (!Types.ObjectId.isValid(id)) {
            await session.abortTransaction();
            return res.status(400).json({ message: "Invalid booking ID." });
        }

        if (!paymentStatus || !SERVICE_PAYMENT_STATUSES.includes(paymentStatus)) {
            await session.abortTransaction();
            return res.status(400).json({
                message: `paymentStatus is required and must be one of: ${SERVICE_PAYMENT_STATUSES.join(", ")}`,
            });
        }

        const existingBooking = await ServiceBooking.findById(id).session(session);
        if (!existingBooking) {
            await session.abortTransaction();
            return res.status(404).json({ message: "Service booking not found." });
        }

        const adminRole = (req as any).admin?.role;
        const normalizedRole = adminRole === "super admin" ? "super-admin" : adminRole;
        const isAdminOrSuper =
            normalizedRole === "admin" || normalizedRole === "super-admin";

        if (paymentStatus === "refunded" && !isAdminOrSuper) {
            await session.abortTransaction();
            return res.status(403).json({
                message:
                    "Access forbidden: Only Admin or Super Admin can mark a service booking as refunded.",
            });
        }

        let existingSuccessful: any = null;
        const expectedAmount = Number(
            existingBooking.totalAmount ?? existingBooking.amount ?? 0,
        );

        if (paymentStatus === "paid") {
            if (method === "flutterwave") {
                await session.abortTransaction();
                return res.status(400).json({
                    message:
                        "Flutterwave payments cannot be marked successful manually without gateway verification.",
                });
            }

            if (method !== undefined && method !== "cash") {
                await session.abortTransaction();
                return res.status(400).json({
                    message: `Unsupported payment method "${method}". Manual service payments only accept "cash".`,
                });
            }

            existingSuccessful = await Payment.findOne({
                serviceBookingId: existingBooking._id,
                status: "successful",
            }).session(session);

            if (!existingSuccessful && expectedAmount > 0 && method !== "cash") {
                await session.abortTransaction();
                return res.status(400).json({
                    message:
                        'Payment method is required and must be "cash" when recording a manual service payment.',
                });
            }
        }

        existingBooking.paymentStatus = paymentStatus;
        await existingBooking.save({ session });

        let createdPaymentId: string | null = null;
        let refundedPaymentId: string | null = null;

        if (paymentStatus === "paid") {
            if (!existingSuccessful && expectedAmount > 0) {
                const hotel = await getOrCreateDefaultHotel();

                const createdPayments = await Payment.create(
                    [
                        {
                            hotelId: hotel._id,
                            userId: existingBooking.user,
                            adminId,
                            paymentFor: "service-booking",
                            serviceBookingId: existingBooking._id,
                            amount: expectedAmount,
                            method: "cash",
                            reference: `CHARLESON-${Date.now()}-${genId()}`,
                            status: "successful",
                            paidAt: new Date(),
                            metadata: {
                                bookingReference: existingBooking.bookingReference,
                                userFullName: existingBooking.customerName,
                                userEmail: existingBooking.customerEmail,
                                source: "service-booking-payment-status",
                            },
                        },
                    ],
                    { session },
                );
                createdPaymentId = createdPayments[0]?._id?.toString() || null;
            }
        } else if (paymentStatus === "refunded") {
            const successfulPayment = await Payment.findOne({
                serviceBookingId: existingBooking._id,
                status: "successful",
            }).session(session);

            if (successfulPayment) {
                successfulPayment.status = "refunded";
                successfulPayment.metadata = {
                    ...(successfulPayment.metadata || {}),
                    refundedAt: new Date().toISOString(),
                    refundedBy: adminId?.toString(),
                    source: "service-booking-payment-status",
                };
                await successfulPayment.save({ session });
                refundedPaymentId = String(successfulPayment._id);
            }
        }

        await session.commitTransaction();

        if (createdPaymentId) {
            const { notifyPaymentReceipt } = await import(
                "#src/utils/booking-emails"
            );
            await notifyPaymentReceipt(createdPaymentId);
        } else if (refundedPaymentId) {
            const { notifyPaymentRefund } = await import(
                "#src/utils/booking-emails"
            );
            await notifyPaymentRefund(refundedPaymentId);
        }

        const booking = await ServiceBooking.findById(id)
            .populate("service")
            .populate("user", "fullName email phone");

        return res.status(200).json({
            message: `Payment status updated to ${paymentStatus}`,
            booking,
            data: booking,
        });
    } catch (error) {
        if (session.inTransaction()) {
            await session.abortTransaction().catch(() => {});
        }
        next(error);
    } finally {
        await session.endSession();
    }
};

// ----------------------
// Update Service Booking Admin Notes (Admin)
// ----------------------
export const updateServiceBookingAdminNotes: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { adminNotes } = req.body;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID." });
        }

        const booking = await ServiceBooking.findByIdAndUpdate(
            id,
            { $set: { adminNotes: adminNotes ? String(adminNotes).trim() : "" } },
            { new: true }
        )
            .populate("service")
            .populate("user", "fullName email phone");

        if (!booking) {
            return res.status(404).json({ message: "Service booking not found." });
        }

        if (status === "confirmed") {
            const { notifyServiceBookingStatus } = await import(
                "#src/utils/booking-emails"
            );
            await notifyServiceBookingStatus(booking._id.toString(), "confirmed");
        } else if (status === "cancelled") {
            const { notifyServiceBookingCancellation } = await import(
                "#src/utils/booking-emails"
            );
            await notifyServiceBookingCancellation(booking._id.toString());
        }

        return res.status(200).json({
            message: "Admin notes updated successfully",
            booking,
            data: booking,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Cancel Service Booking (Customer)
// ----------------------
export const cancelServiceBooking: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const currentUserId = (req as any).user?._id?.toString();

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID." });
        }

        const booking = await ServiceBooking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: "Service booking not found." });
        }

        // Verify ownership
        const bookingUserId = booking.user?.toString();
        if (!currentUserId || bookingUserId !== currentUserId) {
            return res.status(403).json({
                message: "Access forbidden: You do not have permission to cancel this booking.",
            });
        }

        if (booking.status === "cancelled") {
            return res.status(400).json({ message: "Booking is already cancelled." });
        }

        if (booking.status !== "pending") {
            return res.status(400).json({
                message: `Cannot cancel booking with status "${booking.status}". Only pending bookings may be cancelled online.`,
            });
        }

        booking.status = "cancelled";
        await booking.save();

        const populated = await booking.populate([
            { path: "service" },
            { path: "user", select: "fullName email phone" },
        ]);

        const { notifyServiceBookingCancellation } = await import(
            "#src/utils/booking-emails"
        );
        await notifyServiceBookingCancellation(booking._id.toString());

        return res.status(200).json({
            message: "Service booking cancelled successfully",
            booking: populated,
            data: populated,
        });
    } catch (error) {
        next(error);
    }
};
