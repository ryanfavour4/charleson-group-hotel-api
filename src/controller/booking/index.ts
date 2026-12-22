import { RequestHandler } from "express";
import Booking from "#src/models/booking";
import Payment from "#src/models/payment";
import { Types } from "mongoose";
import { getOrCreateDefaultHotel } from "../hotel";
import RoomType from "#src/models/room-type";
import Room from "#src/models/room";
import {
    notifyRoomBookingCancellation,
    notifyRoomBookingCheckoutSurvey,
    notifyRoomBookingStatus,
} from "#src/utils/booking-emails";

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
            breakfast,
            dinner,
            allInclusive,
            phone,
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

        if (roomType.bookingAvailability === "fully-booked") {
            return res.status(400).json({
                message:
                    "This room type is currently fully booked. Please choose another room type.",
            });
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

            if (
                room.status === "maintenance" ||
                room.status === "inactive" ||
                room.isAvailable === false
            ) {
                return res.status(400).json({
                    message: `Room is unavailable for booking (status: ${room.status})`,
                });
            }

            // Validate room availability for date range
            const overlapping = await Booking.findOne({
                roomId: roomId,
                status: { $in: ["pending", "confirmed", "checked-in"] },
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
                status: { $in: ["active", "dirty"] },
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
                    status: { $in: ["pending", "confirmed", "checked-in"] },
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
        // STEP 6 — Calculate the amount of the total stay
        // -----------------------------
        const checkIn = new Date(checkInDate);
        const checkOut = new Date(checkOutDate);
        const diffTime = Math.abs(checkOut.getTime() - checkIn.getTime());
        const totalNights = Math.max(
            Math.ceil(diffTime / (1000 * 60 * 60 * 24)),
            1,
        ); // Ensure at least 1 night

        // 1. Base Room Cost
        const roomTotal = roomType.basePrice * totalNights;

        // 2. Meal Calculations
        // Adjust these prices to match your hotel's actual rates

        let mealsTotalPerDay = 0;
        const additionalGuests = Array.isArray(guests) ? guests : [];
        // Account-based bookings always count the account holder (1) + additional guests.
        // Manual/admin bookings without userId preserve the supplied guest count.
        const guestCount = userId
            ? 1 + additionalGuests.length
            : Math.max(Number(numberOfGuests) || additionalGuests.length || 1, 1);

        if (allInclusive) {
            // If All-Inclusive is true, we usually ignore individual meal selections
            mealsTotalPerDay = roomType.allInclusivePrice;
        } else {
            if (breakfast) mealsTotalPerDay += roomType.breakfastPrice;
            if (dinner) mealsTotalPerDay += roomType.dinnerPrice;
        }

        // Total Meal Cost = (Price per guest * Number of guests) * Number of nights
        const mealsTotal = mealsTotalPerDay * guestCount * totalNights;

        // 3. Final Total
        const amount = roomTotal + mealsTotal;

        const bookingObj = {
            userId: userId || undefined,
            adminId: adminId || undefined,
            roomTypeId,
            roomId: assignedRoomId,
            hotelId: hotel._id,
            guests: additionalGuests,
            checkInDate,
            checkOutDate,
            numberOfGuests: guestCount,
            bookingType,
            phone,
            amount,
            breakfast,
            dinner,
            allInclusive,
            notes,
        };

        // -----------------------------
        // STEP 7 — Save Booking
        // -----------------------------
        const booking = await Booking.create(bookingObj);

        if (booking.userId) {
            await booking.populate("userId", "fullName email");
        }

        if (
            booking.status === "pending" ||
            booking.status === "hold" ||
            booking.status === "confirmed"
        ) {
            await notifyRoomBookingStatus(
                String(booking._id),
                booking.status,
            );
        }

        return res.status(201).json({
            message: "Booking created successfully",
            booking,
        });
    } catch (error: any) {
        console.log(error);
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
        if (!req.admin) {
            return res.status(403).json({
                message:
                    "Access forbidden: Administrative role required to view all bookings",
            });
        }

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
            Booking.countDocuments({ isDeleted: { $ne: true } }),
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
// Get All Bookings By User (Paginated)
// ----------------------
export const getAllBookingsByUser: RequestHandler = async (req, res, next) => {
    try {
        const userId = (req.user as any)?._id; // from auth middleware. if a user is trying to get their bookings
        const adminId = (req.admin as any)?._id; // from auth middleware. if a admin is trying to get user bookings
        const { userId: userParamId } = req.params;
        // if the user is trying to get their own bookings they dont need to have param
        // if admin is trying to get a user booking that means there will be an admin id and they will need a user param id

        let query: any = {};

        // =========================
        // RESOLVE QUERY OWNER
        // =========================

        // Case 1: Normal user → only their own bookings
        if (userId && !adminId) {
            if (userParamId && userParamId !== userId.toString()) {
                return res.status(403).json({
                    message:
                        "Access forbidden: You can only access your own bookings",
                });
            }
            query.userId = userId;
        }

        // Case 2: Admin → must provide a userId param
        else if (adminId) {
            if (!userParamId) {
                return res.status(400).json({
                    message: "userId parameter is required for admin requests",
                });
            }

            if (!Types.ObjectId.isValid(userParamId)) {
                return res.status(400).json({
                    message: "Invalid userId parameter",
                });
            }

            query.userId = userParamId;
        }

        // Case 3: No valid auth
        else {
            return res.status(401).json({
                message: "Unauthorized access",
            });
        }

        let { page = 1, limit = 50 } = req.query;

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const [bookings, total] = await Promise.all([
            Booking.find(query)
                .populate("userId")
                .populate("adminId")
                .populate("roomTypeId")
                .populate("roomId")
                .populate("hotelId")
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
            // Pass 'query' here so it only counts this user's bookings
            Booking.countDocuments(query),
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
            .populate({
                path: "roomTypeId",
                populate: [{ path: "videos" }, { path: "images" }],
            })
            .lean();

        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        // Customer Data Protection: If ordinary user, only permit viewing own booking
        if (!req.admin && req.user) {
            const currentUserId =
                (req.user as any)?._id?.toString() ||
                (req.user as any)?.id?.toString();
            const bookingUserId = (booking.userId as any)?._id
                ? (booking.userId as any)._id.toString()
                : (booking.userId as any)?.toString();

            if (!bookingUserId || bookingUserId !== currentUserId) {
                return res.status(403).json({
                    message:
                        "Access forbidden: You do not have permission to view this booking",
                });
            }
        } else if (!req.admin && !req.user) {
            return res.status(401).json({ message: "Unauthorized access" });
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
            "expired",
            "no-show",
            "hold",
        ];

        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: "Invalid status value" });
        }

        const booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        // Customer Data Protection: If ordinary user, only permit updating own booking and only to "hold" or "cancelled"
        if (!req.admin && req.user) {
            const currentUserId =
                (req.user as any)?._id?.toString() ||
                (req.user as any)?.id?.toString();
            const bookingUserId = (booking.userId as any)?._id
                ? (booking.userId as any)._id.toString()
                : (booking.userId as any)?.toString();

            if (!bookingUserId || bookingUserId !== currentUserId) {
                return res.status(403).json({
                    message:
                        "Access forbidden: You do not have permission to update this booking",
                });
            }

            if (!["hold", "cancelled"].includes(status)) {
                return res.status(403).json({
                    message:
                        "Customers may only request booking hold or cancellation",
                });
            }
        } else if (!req.admin && !req.user) {
            return res.status(401).json({ message: "Unauthorized access" });
        }

        if (booking.status === status) {
            return res.status(400).json({
                message: `Booking is already ${status}`,
            });
        }

        const allowedTransitions: Record<string, string[]> = {
            pending: ["hold", "confirmed", "checked-in", "cancelled", "expired"],
            hold: ["confirmed", "checked-in", "cancelled", "expired"],
            confirmed: ["checked-in", "cancelled", "no-show"],
            "checked-in": ["checked-out"],
            "checked-out": [],
            cancelled: [],
            expired: [],
            "no-show": [],
        };

        // Administrative override: Super Admin & Admin can correct accidental terminal entries
        const isAdminOrSuper =
            req.admin?.role === "admin" || req.admin?.role === "super-admin";

        if (isAdminOrSuper) {
            allowedTransitions["no-show"] = ["confirmed", "checked-in", "cancelled"];
            allowedTransitions["checked-out"] = ["checked-in"];
        }

        const allowedNext = allowedTransitions[booking.status] || [];

        if (!allowedNext.includes(status)) {
            return res.status(400).json({
                message: `Cannot change booking from ${booking.status} to ${status}`,
            });
        }

        const previousStatus = booking.status;

        booking.status = status;
        await booking.save();

        // Automatically mark assigned room dirty on genuine checkout transition
        if (
            status === "checked-out" &&
            previousStatus !== "checked-out" &&
            booking.roomId
        ) {
            await Room.findByIdAndUpdate(booking.roomId, {
                $set: {
                    status: "dirty",
                    statusChangedBy: null,
                },
            });
        }

        // =========================
        // Post-persistence transactional notifications (non-blocking)
        // =========================
        if (
            (status === "confirmed" || status === "hold") &&
            previousStatus !== status
        ) {
            await notifyRoomBookingStatus(String(booking._id), status);
        } else if (status === "cancelled" && previousStatus !== "cancelled") {
            await notifyRoomBookingCancellation(String(booking._id));
        } else if (status === "checked-out" && !booking.surveySent) {
            await notifyRoomBookingCheckoutSurvey(String(booking._id));
        }

        return res.status(200).json({
            message: "Booking status updated",
            booking,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Update Unpaid Booking (pending / hold)
// ----------------------
export const updateUnpaidBooking: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID" });
        }

        const {
            checkInDate,
            checkOutDate,
            guests,
            breakfast,
            dinner,
            allInclusive,
        } = req.body as {
            checkInDate?: string | Date;
            checkOutDate?: string | Date;
            guests?: Array<{
                firstName?: string;
                lastName?: string;
                email?: string;
                phoneNumber?: string;
            }>;
            breakfast?: boolean;
            dinner?: boolean;
            allInclusive?: boolean;
        };

        const isStaffOrAdmin = Boolean(
            req.admin &&
                ["admin", "staff", "super-admin"].includes(req.admin.role || ""),
        );
        const currentUserId =
            (req.user as any)?._id?.toString() ||
            (req.user as any)?.id?.toString();

        if (!isStaffOrAdmin && !currentUserId) {
            return res.status(401).json({ message: "Unauthorized access" });
        }

        if (guests !== undefined && !Array.isArray(guests)) {
            return res
                .status(400)
                .json({ message: "Guests must be an array" });
        }

        if (Array.isArray(guests)) {
            for (const g of guests) {
                if (!g?.firstName?.trim() || !g?.lastName?.trim()) {
                    return res.status(400).json({
                        message:
                            "Each additional guest must include a firstName and lastName",
                    });
                }
            }
        }

        const maxRetries = 2;
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            const session = await Booking.startSession();
            session.startTransaction();

            try {
                const booking = await Booking.findById(id).session(session);
                if (!booking) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res
                        .status(404)
                        .json({ message: "Booking not found" });
                }

                if (!isStaffOrAdmin) {
                    const bookingUserId = booking.userId?.toString();
                    if (!bookingUserId || bookingUserId !== currentUserId) {
                        if (session.inTransaction()) {
                            await session.abortTransaction();
                        }
                        return res.status(403).json({
                            message:
                                "Access forbidden: You do not have permission to modify this booking",
                        });
                    }
                }

                if (!["pending", "hold"].includes(booking.status)) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message: `Cannot modify a booking with status '${booking.status}'`,
                    });
                }

                if (booking.paymentStatus === "paid") {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message:
                            "Cannot modify a booking that has already been paid for",
                    });
                }

                const hasSuccessfulPayment = await Payment.exists({
                    roomBookingId: booking._id,
                    status: "successful",
                }).session(session);

                if (hasSuccessfulPayment) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message:
                            "Cannot modify a booking with a successful payment",
                    });
                }

                const nextCheckIn =
                    checkInDate !== undefined
                        ? new Date(checkInDate)
                        : new Date(booking.checkInDate);
                const nextCheckOut =
                    checkOutDate !== undefined
                        ? new Date(checkOutDate)
                        : new Date(booking.checkOutDate);

                if (
                    Number.isNaN(nextCheckIn.getTime()) ||
                    Number.isNaN(nextCheckOut.getTime())
                ) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res
                        .status(400)
                        .json({ message: "Invalid check-in or check-out date" });
                }

                if (nextCheckIn >= nextCheckOut) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message: "Check-out must be after check-in",
                    });
                }

                const roomType = await RoomType.findById(
                    booking.roomTypeId,
                ).session(session);
                if (!roomType) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res
                        .status(400)
                        .json({ message: "Invalid roomTypeId" });
                }

                const normalizedGuests =
                    guests !== undefined
                        ? guests.map((g) => ({
                              firstName: String(g.firstName || "").trim(),
                              lastName: String(g.lastName || "").trim(),
                              ...(g.email ? { email: String(g.email).trim() } : {}),
                              ...(g.phoneNumber
                                  ? { phoneNumber: String(g.phoneNumber).trim() }
                                  : {}),
                          }))
                        : booking.guests;

                const nextGuestCount = booking.userId
                    ? 1 + normalizedGuests.length
                    : Math.max(
                          Number(
                              req.body.numberOfGuests ?? booking.numberOfGuests,
                          ) ||
                              normalizedGuests.length ||
                              1,
                          1,
                      );

                if (nextGuestCount > roomType.maxGuests) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message: `Guest count (${nextGuestCount}) exceeds room maximum capacity (${roomType.maxGuests})`,
                    });
                }

                const nextAllInclusive =
                    allInclusive !== undefined
                        ? Boolean(allInclusive)
                        : Boolean(booking.allInclusive);
                const nextBreakfast =
                    breakfast !== undefined
                        ? Boolean(breakfast)
                        : Boolean(booking.breakfast);
                const nextDinner =
                    dinner !== undefined
                        ? Boolean(dinner)
                        : Boolean(booking.dinner);

                const diffTime = Math.abs(
                    nextCheckOut.getTime() - nextCheckIn.getTime(),
                );
                const totalNights = Math.max(
                    Math.ceil(diffTime / (1000 * 60 * 60 * 24)),
                    1,
                );
                const pricePerNight = roomType.basePrice;
                const roomTotal = pricePerNight * totalNights;

                let mealsTotalPerDay = 0;
                if (nextAllInclusive) {
                    mealsTotalPerDay = roomType.allInclusivePrice || 0;
                } else {
                    if (nextBreakfast) {
                        mealsTotalPerDay += roomType.breakfastPrice || 0;
                    }
                    if (nextDinner) {
                        mealsTotalPerDay += roomType.dinnerPrice || 0;
                    }
                }
                const mealsTotal = mealsTotalPerDay * nextGuestCount * totalNights;
                const amount = roomTotal + mealsTotal;

                // Keep existing physical room if still eligible and conflict-free, else pick another in same room type
                let assignedRoomId = booking.roomId;
                let currentRoomValid = false;

                if (booking.roomId) {
                    const currentRoom = await Room.findOne({
                        _id: booking.roomId,
                        roomTypeId: booking.roomTypeId,
                        status: { $in: ["active", "dirty"] },
                        isAvailable: true,
                    }).session(session);

                    if (currentRoom) {
                        const conflict = await Booking.findOne({
                            _id: { $ne: booking._id },
                            roomId: currentRoom._id,
                            status: {
                                $in: ["pending", "confirmed", "checked-in"],
                            },
                            checkInDate: { $lt: nextCheckOut },
                            checkOutDate: { $gt: nextCheckIn },
                        }).session(session);

                        if (!conflict) {
                            currentRoomValid = true;
                        }
                    }
                }

                if (!currentRoomValid) {
                    const hotel = await getOrCreateDefaultHotel();
                    const candidateRooms = await Room.find({
                        roomTypeId: booking.roomTypeId,
                        hotelId: booking.hotelId || hotel._id,
                        status: { $in: ["active", "dirty"] },
                        isAvailable: true,
                    }).session(session);

                    let foundRoomId: Types.ObjectId | undefined;
                    for (const room of candidateRooms) {
                        const conflict = await Booking.findOne({
                            _id: { $ne: booking._id },
                            roomId: room._id,
                            status: {
                                $in: ["pending", "confirmed", "checked-in"],
                            },
                            checkInDate: { $lt: nextCheckOut },
                            checkOutDate: { $gt: nextCheckIn },
                        }).session(session);

                        if (!conflict) {
                            foundRoomId = room._id as Types.ObjectId;
                            break;
                        }
                    }

                    if (!foundRoomId) {
                        if (session.inTransaction()) {
                            await session.abortTransaction();
                        }
                        return res.status(400).json({
                            message:
                                "No rooms available for selected date range",
                        });
                    }
                    assignedRoomId = foundRoomId as any;
                }

                // Invalidate stale pending/processing payment attempts so old checkouts cannot settle modified booking
                await Payment.updateMany(
                    {
                        roomBookingId: booking._id,
                        status: { $in: ["pending", "processing"] },
                    },
                    { $set: { status: "cancelled" } },
                    { session },
                );

                booking.checkInDate = nextCheckIn;
                booking.checkOutDate = nextCheckOut;
                booking.guests = normalizedGuests as any;
                booking.numberOfGuests = nextGuestCount;
                booking.breakfast = nextBreakfast;
                booking.dinner = nextDinner;
                booking.allInclusive = nextAllInclusive;
                booking.roomId = assignedRoomId;
                booking.totalNights = totalNights;
                booking.pricePerNight = pricePerNight;
                booking.amount = amount;

                await booking.save({ session });
                await session.commitTransaction();

                const populatedBooking = await Booking.findById(booking._id)
                    .populate("userId", "fullName email phone avatar")
                    .populate("roomTypeId")
                    .populate("roomId");

                return res.status(200).json({
                    message: "Booking updated successfully",
                    booking: populatedBooking || booking,
                });
            } catch (err: any) {
                if (session.inTransaction()) {
                    await session.abortTransaction();
                }

                const isTransient =
                    err?.hasErrorLabel?.("TransientTransactionError") ||
                    err?.code === 112;
                if (isTransient && attempt < maxRetries) {
                    continue;
                }
                throw err;
            } finally {
                session.endSession();
            }
        }
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Reassign Physical Room (Admin / Staff / Super Admin)
// ----------------------
export const reassignBookingRoom: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { roomId } = req.body as { roomId?: string };

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID" });
        }

        if (!roomId || !Types.ObjectId.isValid(roomId)) {
            return res.status(400).json({ message: "Valid roomId is required" });
        }

        const reassignableStatuses = [
            "pending",
            "hold",
            "confirmed",
            "checked-in",
        ];

        const maxRetries = 2;
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            const session = await Booking.startSession();
            session.startTransaction();

            try {
                const booking = await Booking.findById(id).session(session);
                if (!booking) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res
                        .status(404)
                        .json({ message: "Booking not found" });
                }

                if (!reassignableStatuses.includes(booking.status)) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message: `Cannot reassign room for a ${booking.status} booking`,
                    });
                }

                if (booking.roomId?.toString() === roomId) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message: "Booking is already assigned to this room",
                    });
                }

                const targetRoom = await Room.findById(roomId).session(session);
                if (!targetRoom) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res
                        .status(404)
                        .json({ message: "Replacement room not found" });
                }

                if (
                    targetRoom.roomTypeId?.toString() !==
                    booking.roomTypeId?.toString()
                ) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message:
                            "Replacement room must belong to the same room type",
                    });
                }

                if (
                    booking.hotelId &&
                    targetRoom.hotelId &&
                    booking.hotelId.toString() !== targetRoom.hotelId.toString()
                ) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message: "Replacement room does not belong to this hotel",
                    });
                }

                if (
                    targetRoom.isAvailable === false ||
                    targetRoom.status === "maintenance" ||
                    targetRoom.status === "inactive"
                ) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message: `Replacement room is unavailable (status: ${targetRoom.status})`,
                    });
                }

                if (
                    booking.status === "checked-in" &&
                    targetRoom.status !== "active"
                ) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message:
                            "Checked-in bookings can only be reassigned to an active room",
                    });
                }

                // Keep overlap status rules consistent with booking creation
                const overlapping = await Booking.findOne({
                    _id: { $ne: booking._id },
                    roomId: targetRoom._id,
                    status: { $in: ["pending", "confirmed", "checked-in"] },
                    checkInDate: { $lt: booking.checkOutDate },
                    checkOutDate: { $gt: booking.checkInDate },
                }).session(session);

                if (overlapping) {
                    if (session.inTransaction()) {
                        await session.abortTransaction();
                    }
                    return res.status(400).json({
                        message:
                            "Replacement room is unavailable for the selected booking dates",
                    });
                }

                const previousRoomId = booking.roomId;
                booking.roomId = targetRoom._id as any;
                await booking.save({ session });

                if (booking.status === "checked-in" && previousRoomId) {
                    await Room.findByIdAndUpdate(
                        previousRoomId,
                        {
                            $set: {
                                status: "dirty",
                                statusChangedBy: null,
                            },
                        },
                        { session },
                    );
                }

                await session.commitTransaction();

                const populatedBooking = await Booking.findById(booking._id)
                    .populate("userId")
                    .populate("roomTypeId")
                    .populate("roomId")
                    .populate("adminId");

                return res.status(200).json({
                    message: "Room reassigned successfully",
                    booking: populatedBooking || booking,
                });
            } catch (err: any) {
                if (session.inTransaction()) {
                    await session.abortTransaction();
                }

                const isTransient =
                    err?.hasErrorLabel?.("TransientTransactionError") ||
                    err?.code === 112;
                if (isTransient && attempt < maxRetries) {
                    continue;
                }
                throw err;
            } finally {
                session.endSession();
            }
        }
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Soft Delete Booking
// ----------------------
export const deleteBooking: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        // 1. Validate ID
        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID" });
        }

        // 2. Find and update 'isDeleted' to true
        const booking = await Booking.findByIdAndUpdate(
            id,
            { isDeleted: true },
            { new: true }, // Returns the updated document
        );

        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        return res.status(200).json({
            message: "Booking moved to trash successfully",
            id,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Get All Soft-Deleted Bookings (Trash)
// ----------------------
export const getDeletedBookings: RequestHandler = async (req, res, next) => {
    try {
        let { page = 1, limit = 50 } = req.query;
        const skip = (Number(page) - 1) * Number(limit);

        const bookings = await Booking.find({ isDeleted: true })
            .setOptions({ includeDeleted: true }) // 👈 Bypasses the global filter
            .populate("userId roomTypeId roomId")
            .skip(skip)
            .limit(Number(limit))
            .sort({ updatedAt: -1 }) // Sorted by most recently deleted
            .lean();

        return res.status(200).json({
            message: "Trash retrieved successfully",
            count: bookings.length,
            bookings,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Restore a Deleted Booking
// ----------------------
export const restoreBooking: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        const booking = await Booking.findOneAndUpdate(
            { _id: id, isDeleted: true },
            { isDeleted: false },
            { new: true, includeDeleted: true }, // 👈 Must includeDeleted to find it!
        ).setOptions({ includeDeleted: true });

        if (!booking) {
            return res
                .status(404)
                .json({ message: "Deleted booking not found" });
        }

        return res.status(200).json({
            message: "Booking restored successfully",
            booking,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Permanently Delete (Hard Delete)
// ----------------------
export const hardDeleteBooking: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        const booking = await Booking.findOneAndDelete({
            _id: id,
            isDeleted: true,
        }).setOptions({ includeDeleted: true });

        if (!booking) {
            return res
                .status(404)
                .json({ message: "Booking not found in trash" });
        }

        return res
            .status(200)
            .json({ message: "Booking permanently destroyed" });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Check Room Type Availability
// ----------------------
export const checkAvailability: RequestHandler = async (req, res, next) => {
    try {
        const { roomTypeId, checkInDate, checkOutDate } = req.query;

        // 1. Basic Validation
        if (!roomTypeId || !checkInDate || !checkOutDate) {
            return res.status(400).json({
                message:
                    "roomTypeId, checkInDate, and checkOutDate are required",
            });
        }

        const checkIn = new Date(checkInDate as string);
        const checkOut = new Date(checkOutDate as string);

        if (checkIn >= checkOut) {
            return res
                .status(400)
                .json({ message: "Check-out must be after check-in" });
        }

        if (Types.ObjectId.isValid(roomTypeId as string)) {
            const roomType = await RoomType.findById(roomTypeId).lean();
            if (roomType?.bookingAvailability === "fully-booked") {
                return res.status(200).json({
                    available: false,
                    message:
                        "This room type is currently fully booked. Please choose another room type.",
                    availableRooms: [],
                });
            }
        }

        const hotel = await getOrCreateDefaultHotel();

        // 2. Find all bookable rooms of this type (dirty rooms remain eligible for future bookings)
        const rooms = await Room.find({
            roomTypeId,
            hotelId: hotel._id,
            status: { $in: ["active", "dirty"] },
            isAvailable: true,
        });

        if (!rooms.length) {
            return res.status(200).json({
                available: false,
                message: "No active rooms found for this category",
                availableRooms: [],
            });
        }

        // 3. Filter rooms by checking overlaps in the Booking collection
        const availableRooms = [];

        for (const room of rooms) {
            const overlapping = await Booking.findOne({
                roomId: room._id,
                status: { $in: ["pending", "confirmed", "checked-in"] },
                $or: [
                    {
                        checkInDate: { $lt: checkOut },
                        checkOutDate: { $gt: checkIn },
                    },
                ],
            });

            if (!overlapping) {
                availableRooms.push(room);
            }
        }

        // 4. Return results
        return res.status(200).json({
            available: availableRooms.length > 0,
            count: availableRooms.length,
            availableRooms: availableRooms, // Useful if you want the user to pick a specific room number
        });
    } catch (error) {
        next(error);
    }
};
