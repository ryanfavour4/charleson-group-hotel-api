import { RequestHandler } from "express";
import Booking from "#src/models/booking";
import { Types } from "mongoose";
import { getOrCreateDefaultHotel } from "../hotel";

// ----------------------
// Create Booking
// ----------------------
export const createBooking: RequestHandler = async (req, res, next) => {
    try {
        const {
            userId,
            adminId,
            roomTypeId,
            roomId,
            guests,
            checkInDate,
            checkOutDate,
            numberOfGuests,
            bookingType,
            notes,
        } = req.body;

        if (!userId && !adminId) {
            return res
                .status(400)
                .json({ message: "Either userId or adminId must be provided" });
        }

        const hotel = await getOrCreateDefaultHotel();

        // Optional: auto-assign room if bookingType is automatic and no roomId
        let assignedRoomId = roomId;
        if (bookingType === "automatic" && !roomId) {
            // TODO: implement room availability logic here
            // assignedRoomId = await getAvailableRoom(roomTypeId, checkInDate, checkOutDate);
        }

        const booking = new Booking({
            userId: userId ? userId : undefined,
            adminId: adminId ? adminId : undefined,
            roomTypeId: roomTypeId,
            roomId: assignedRoomId ? assignedRoomId : undefined,
            hotelId: hotel._id ? hotel._id : undefined,
            guests: guests || [],
            checkInDate,
            checkOutDate,
            numberOfGuests,
            bookingType,
            notes,
        });

        await booking.save();

        return res.status(201).json({
            message: "Booking created successfully",
            booking,
        });
    } catch (error: any) {
        if (error.name === "ValidationError") {
            return res.status(400).json({ message: error.message });
        }
        next(error);
    }
};

// ----------------------
// Get All Bookings (Paginated)
// ----------------------
export const getAllBookings: RequestHandler = async (req, res, next) => {
    try {
        let { page = "1", limit = "50" } = req.query;

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const [bookings, total] = await Promise.all([
            Booking.find()
                .populate("userId")
                .populate("adminId")
                .populate("roomTypeId")
                .populate("roomId")
                .populate("hotelId")
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
            Booking.countDocuments(),
        ]);

        return res.status(200).json({
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord: total,
                totalPages: Math.ceil(total / limitNum),
            },
            message: "Bookings retrieved successfully",
            bookings,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Get Booking by ID
// ----------------------
export const getBookingById: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID" });
        }

        const booking = await Booking.findById(id)
            .populate("userId")
            .populate("adminId")
            .populate("roomTypeId")
            .populate("roomId")
            .populate("hotelId")
            .lean();

        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        return res.status(200).json({ message: "Booking retrieved", booking });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Update Booking Status
// ----------------------
export const updateBookingStatus: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID" });
        }

        const validStatuses = [
            "pending",
            "confirmed",
            "checked-in",
            "checked-out",
            "cancelled",
        ];

        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: "Invalid status value" });
        }

        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        booking.status = status;
        await booking.save();

        return res
            .status(200)
            .json({ message: "Booking status updated", booking });
    } catch (error) {
        next(error);
    }
};
