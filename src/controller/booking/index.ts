import { RequestHandler } from "express";
import Booking from "#src/models/booking";
import { Types } from "mongoose";
import { getOrCreateDefaultHotel } from "../hotel";
import RoomType from "#src/models/room-type";
import Room from "#src/models/room";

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

        // -----------------------------
        // STEP 1 — Validate user/admin
        // -----------------------------
        if (!userId && !adminId) {
            return res.status(400).json({
                message: "Either userId or adminId must be provided",
            });
        }

        // -----------------------------
        // STEP 2 — Validate dates
        // -----------------------------
        if (!checkInDate || !checkOutDate) {
            return res
                .status(400)
                .json({ message: "Check In Date and Check Out Date required" });
        }

        if (new Date(checkInDate) >= new Date(checkOutDate)) {
            return res
                .status(400)
                .json({ message: "Check-out must be after check-in" });
        }

        const hotel = await getOrCreateDefaultHotel();

        // -----------------------------
        // STEP 3 — Validate room type
        // -----------------------------
        const roomType = await RoomType.findById(roomTypeId);
        if (!roomType) {
            return res.status(400).json({ message: "Invalid roomTypeId" });
        }

        let assignedRoomId = undefined;

        // -----------------------------
        // STEP 4 — Manual Booking
        // -----------------------------
        if (bookingType === "manual") {
            if (!roomId) {
                return res
                    .status(400)
                    .json({ message: "roomId is required for manual booking" });
            }

            const room = await Room.findById(roomId);
            if (!room) {
                return res.status(400).json({ message: "Invalid roomId" });
            }

            if (room.roomTypeId.toString() !== roomTypeId) {
                return res.status(400).json({
                    message: "Room does not belong to this room type",
                });
            }

            if (room.hotelId && hotel._id) {
                if (room.hotelId.toString() !== hotel._id.toString()) {
                    return res.status(400).json({
                        message: "Room does not belong to this hotel",
                    });
                }
            }

            // Validate room availability for date range
            const overlapping = await Booking.findOne({
                roomId: roomId,
                $or: [
                    {
                        checkInDate: { $lt: checkOutDate },
                        checkOutDate: { $gt: checkInDate },
                    },
                ],
            });

            if (overlapping) {
                return res
                    .status(400)
                    .json({ message: "Room unavailable for selected dates" });
            }

            assignedRoomId = roomId;
        }

        // -----------------------------
        // STEP 5 — Automatic Booking
        // -----------------------------
        if (bookingType === "automatic") {
            const rooms = await Room.find({
                roomTypeId,
                hotelId: hotel._id,
                status: "active",
                isAvailable: true,
            });

            if (!rooms.length) {
                return res
                    .status(400)
                    .json({ message: "No active rooms in this type" });
            }

            // find available room based on date overlap
            for (const room of rooms) {
                const overlapping = await Booking.findOne({
                    roomId: room._id,
                    $or: [
                        {
                            checkInDate: { $lt: checkOutDate },
                            checkOutDate: { $gt: checkInDate },
                        },
                    ],
                });

                if (!overlapping) {
                    assignedRoomId = room._id;
                    break;
                }
            }

            if (!assignedRoomId) {
                return res.status(400).json({
                    message: "No rooms available for selected date range",
                });
            }
        }

        // -----------------------------
        // STEP 6 — Save Booking
        // -----------------------------
        const booking = await Booking.create({
            userId: userId || undefined,
            adminId: adminId || undefined,
            roomTypeId,
            roomId: assignedRoomId,
            hotelId: hotel._id,
            guests: guests || [],
            checkInDate,
            checkOutDate,
            numberOfGuests,
            bookingType,
            notes,
        });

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
        let { page = 1, limit = 50 } = req.query;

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
