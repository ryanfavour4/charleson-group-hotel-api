import { RequestHandler } from "express";
import mongoose, { Types } from "mongoose";
import Service from "#src/models/service";
import ServiceBooking from "#src/models/service-booking";
import { IUser } from "#src/types/user.model";
import { IAdmin } from "#src/types/admin.model";

export const createServiceBooking: RequestHandler = async (req, res, next) => {
    try {
        const {
            serviceId,
            date,
            startTime,
            endTime,
            numberOfPeople,
            items = [],
            notes,
        } = req.body;

        const user: IUser = (req as any).user;
        const admin: IAdmin = (req as any).admin;

        // --- BASIC VALIDATION ---
        if (!serviceId || !date) {
            return res.status(400).json({
                message: "Service id and date are required",
            });
        }

        if (!mongoose.isValidObjectId(serviceId)) {
            return res.status(400).json({ message: "Invalid serviceId" });
        }

        // --- FETCH SERVICE ---
        const service = await Service.findById(serviceId);
        if (!service || !service.isActive) {
            return res.status(404).json({
                message: "Service not found or inactive",
            });
        }

        let amount = 0;

        /**
         * ==========================
         * ITEM-BASED BOOKING
         * ==========================
         */
        if (items.length > 0) {
            if (!service.items || service.items.length === 0) {
                return res.status(400).json({
                    message: "This service does not support item booking",
                });
            }

            const serviceItemMap = new Map(
                service.items.map((i: any) => [i._id.toString(), i])
            );

            for (const item of items) {
                const serviceItem = serviceItemMap.get(item.itemId.toString());

                if (!serviceItem) {
                    return res.status(400).json({
                        message: `Invalid item selected`,
                        itemId: item.itemId,
                    });
                }

                item.price = serviceItem.price; // snapshot
                amount += serviceItem.price * item.quantity;
            }
        }

        /**
         * ==========================
         * TIME-BASED BOOKING
         * ==========================
         */
        if (startTime && endTime) {
            if (!numberOfPeople || numberOfPeople < 1) {
                return res.status(400).json({
                    message: "numberOfPeople is required for time bookings",
                });
            }

            if (!service.pricePerHour && !service.pricePerDay) {
                return res.status(400).json({
                    message: "This service does not support time-based booking",
                });
            }

            if (service.pricePerHour) {
                const start = new Date(startTime);
                const end = new Date(endTime);

                const durationMs = end.getTime() - start.getTime();
                if (durationMs <= 0) {
                    return res.status(400).json({
                        message: "Invalid booking duration",
                    });
                }

                const hours = durationMs / (1000 * 60 * 60);
                amount += hours * service.pricePerHour * numberOfPeople;
            }

            if (service.pricePerDay) {
                amount += service.pricePerDay * numberOfPeople;
            }
        }

        // --- FINAL SAFETY ---
        if (amount <= 0) {
            return res.status(400).json({
                message: "Calculated amount is invalid",
            });
        }

        // --- CREATE BOOKING ---
        const booking = await ServiceBooking.create({
            userId: user?._id,
            adminId: admin?._id,
            serviceId,
            date,
            startTime,
            endTime,
            numberOfPeople,
            items,
            amount,
            notes,
            status: "pending",
        });

        const populated = await booking.populate([
            { path: "serviceId" },
            { path: "userId", select: "fullName email" },
            { path: "adminId", select: "fullName email role" },
        ]);

        return res.status(201).json({
            message: "Service booking created successfully",
            booking: populated,
        });
    } catch (error) {
        console.log("CREATE SERVICE BOOKING ERROR:", error);
        next(error);
    }
};

export const getAllServiceBookings: RequestHandler = async (req, res, next) => {
    try {
        const { page = 1, limit = 20, status, serviceId, date } = req.query;

        const query: any = {};

        if (status) query.status = status;
        if (serviceId) query.serviceId = serviceId;
        if (date) query.date = new Date(date as string);

        const skip = (Number(page) - 1) * Number(limit);

        const bookings = await ServiceBooking.find(query)
            .populate("serviceId")
            .populate("userId", "fullName email")
            .populate("adminId", "fullName email")
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(Number(limit))
            .lean();

        const total = await ServiceBooking.countDocuments(query);

        return res.status(200).json({
            message: "Service bookings fetched successfully",
            bookings,
            pagination: {
                page: Number(page),
                limit: Number(limit),
                totalRecords: total,
                totalPages: Math.ceil(total / Number(limit)),
            },
        });
    } catch (err) {
        next(err);
    }
};

export const getMyServiceBookings: RequestHandler = async (req, res, next) => {
    try {
        const userId = (req.user as IUser)?._id;

        const bookings = await ServiceBooking.find({ userId })
            .populate("serviceId")
            .sort({ createdAt: -1 })
            .lean();

        return res.status(200).json({
            message: "Your service bookings fetched successfully",
            bookings,
        });
    } catch (err) {
        next(err);
    }
};

export const getMyServiceBookingById: RequestHandler = async (
    req,
    res,
    next
) => {
    const { id } = req.params;

    const user = req.user as IUser | undefined;

    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({ message: "Invalid booking ID" });
    }

    try {
        const booking = await ServiceBooking.findById(id)
            .populate("serviceId")
            .populate("userId", "fullName email")
            .populate("adminId", "fullName email role");

        if (!booking) {
            return res.status(404).json({
                message: "Service booking not found",
            });
        }

        // If logged in as USER, enforce ownership
        if (
            user &&
            booking.userId?.toString() !== (user as any)._id.toString()
        ) {
            return res.status(403).json({
                message: "You don't have permission to view this booking",
            });
        }

        const populated = booking.populate([
            { path: "serviceId" },
            { path: "userId", select: "fullName email" },
            { path: "adminId", select: "fullName email" },
        ]);

        return res.status(200).json({
            message: "Service booking fetched successfully",
            booking: populated,
        });
    } catch (err) {
        next(err);
    }
};

export const updateServiceBookingStatus: RequestHandler = async (
    req,
    res,
    next
) => {
    const { id } = req.params;
    const { status } = req.body;

    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({ message: "Invalid booking ID" });
    }

    const allowedStatuses = [
        "pending",
        "confirmed",
        "in-progress",
        "completed",
        "cancelled",
    ];

    if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
            message: "Invalid booking status",
        });
    }

    try {
        const booking = await ServiceBooking.findById(id);

        if (!booking) {
            return res.status(404).json({
                message: "Service booking not found",
            });
        }

        booking.status = status;
        booking.adminId = req.admin?._id as Types.ObjectId; // track who updated it

        await booking.save();

        const populated = await booking.populate([
            { path: "serviceId" },
            { path: "userId", select: "fullName email" },
            { path: "adminId", select: "fullName email" },
        ]);

        return res.status(200).json({
            message: "Booking status updated successfully",
            booking: populated,
        });
    } catch (err) {
        next(err);
    }
};
