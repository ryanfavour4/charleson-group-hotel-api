import RoomTypes from "#src/models/room-type";
import Room from "#src/models/room";
import Upload from "#src/models/upload";
import Booking from "#src/models/booking";
import { RequestHandler } from "express";
import mongoose, { Types } from "mongoose";
import { getOrCreateDefaultHotel } from "../hotel";

export const createRoomType: RequestHandler = async (req, res, next) => {
    try {
        const {
            name,
            description,
            amenities,
            bedType,
            roomSize,
            images = [],
            videos = [],
            basePrice,
            breakfastPrice,
            dinnerPrice,
            allInclusivePrice,
            airportPickupPrice,
            totalRooms,
            maxGuests,
            tags = [],
        } = req.body;

        const hotel = await getOrCreateDefaultHotel();

        // --- VALIDATION ---
        if (
            !name ||
            !bedType ||
            !roomSize ||
            !basePrice ||
            !totalRooms ||
            !maxGuests
        ) {
            return res.status(400).json({
                message: "Missing required fields",
            });
        }

        // create slug + prevent duplicates
        const slug = name.toLowerCase().replace(/\s+/g, "-");
        const exists = await RoomTypes.findOne({ slug });
        if (exists) {
            return res
                .status(400)
                .json({ message: "Room type already exists" });
        }

        // --- VALIDATE UPLOAD IDS ---
        const allIds = [...images, ...videos];
        const invalidIds = allIds.filter((id) => !mongoose.isValidObjectId(id));

        if (invalidIds.length > 0) {
            return res.status(400).json({
                message: "Invalid image/video upload IDs",
                invalidIds,
            });
        }

        // Check existence in Upload collection
        const existingUploads = await Upload.find({ _id: { $in: allIds } });

        // Extract only the IDs of the uploads from DB
        const existingIds = existingUploads.map((u) => u.id.toString());

        // Find missing IDs
        const invalidUploads = allIds.filter((id) => !existingIds.includes(id));

        if (invalidUploads.length > 0) {
            return res.status(400).json({
                message: "One or more upload IDs do not exist",
                validUploads: existingUploads, // full upload objects that exist
                invalidUploads, // array of IDs that are missing
            });
        }

        // --- CREATE ---
        const roomType = await RoomTypes.create({
            name,
            description,
            amenities,
            bedType,
            roomSize,
            images,
            videos,
            basePrice,
            breakfastPrice,
            dinnerPrice,
            allInclusivePrice,
            airportPickupPrice,
            totalRooms,
            maxGuests,
            tags,
            hotelId: hotel._id,
            addedBy: req.admin?._id, // admin middleware
            slug,
        });

        const populated = await roomType.populate([
            { path: "images" },
            { path: "videos" },
            { path: "addedBy", select: "fullName role email" },
        ]);

        return res.status(201).json({
            message: "Room type created successfully",
            data: populated,
        });
    } catch (error) {
        console.log("CREATE ROOM TYPE ERROR:", error);
        // Error handling remains correct
        next(error);
    }
};

export const getRoomTypes: RequestHandler = async (req, res, next) => {
    try {
        const { hotelId, page = 1, limit = 50 } = req.query;

        const query: any = {};
        if (hotelId) query.hotelId = hotelId;

        const skip = (Number(page) - 1) * Number(limit);

        const roomTypes = await RoomTypes.find(query)
            .populate("images")
            .populate("videos")
            .populate("addedBy", "fullName email role")
            .populate("hotelId")
            .skip(skip)
            .limit(Number(limit))
            .lean();

        const total = await RoomTypes.countDocuments(query);

        return res.status(200).json({
            message: "Room types fetched successfully",
            data: roomTypes,
            pagination: {
                page: Number(page),
                limit: Number(limit),
                totalDbRecord: total,
                totalPages: Math.ceil(total / Number(limit)),
            },
        });
    } catch (err) {
        next(err);
    }
};

export const getRoomTypeById: RequestHandler = async (req, res, next) => {
    const id = req.params.id as string;

    try {
        const roomType = await RoomTypes.findById(id)
            .populate("images")
            .populate("videos")
            .populate("addedBy", "fullName email role")
            .populate("hotelId")
            .lean();

        // --- Mongoose/API Improvement 2: Handle 404 Not Found ---
        if (!roomType) {
            return res.status(404).json({
                message: `Room Type with ID ${id} not found.`,
            });
        }

        // 3. Use 200 OK status code for successful GET requests
        res.status(200).json({
            // Consider a more informative message
            message: "Room type fetched successfully",
            data: roomType,
        });
    } catch (error) {
        // Error handling remains correct
        next(error);
    }
};

export const updateRoomType: RequestHandler = async (req, res, next) => {
    const id = req.params.id as string;

    // --- Mongoose/API Improvement 1: Validate ID Format ---
    // If the ID isn't even a valid MongoDB ObjectId format, it's a Bad Request (400)
    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            message: "Invalid user ID format.",
        });
    }

    try {
        // Find the room type first
        const roomType = await RoomTypes.findById(id);
        if (!roomType) {
            return res.status(404).json({ message: "Room type not found" });
        }

        const {
            name,
            description,
            amenities,
            bedType,
            roomSize,
            images,
            videos,
            basePrice,
            breakfastPrice,
            dinnerPrice,
            allInclusivePrice,
            airportPickupPrice,
            totalRooms,
            discountPercent,
            maxGuests,
            tags,
            isFeatured,
            status,
        } = req.body;

        // --- Validate upload IDs ONLY if provided ---
        const allIds: string[] = [...(images || []), ...(videos || [])];

        if (allIds.length > 0) {
            // validate objectId format
            const invalidIds = allIds.filter(
                (id) => !mongoose.isValidObjectId(id),
            );
            if (invalidIds.length > 0) {
                return res.status(400).json({
                    message: "Invalid image/video upload IDs",
                    invalidIds,
                });
            }

            // validate existence
            const existingUploads = await Upload.find({ _id: { $in: allIds } });
            const existingIds = existingUploads.map((u) => u.id.toString());
            const invalidUploads = allIds.filter(
                (id) => !existingIds.includes(id),
            );

            if (invalidUploads.length > 0) {
                return res.status(400).json({
                    message: "One or more upload IDs do not exist",
                    invalidUploads,
                });
            }
        }

        // --- Apply changes selectively ---
        if (name) {
            roomType.name = name;
            roomType.slug = name.toLowerCase().replace(/\s+/g, "-");
        }

        if (description !== undefined) roomType.description = description;
        if (bedType) roomType.bedType = bedType;
        if (roomSize) roomType.roomSize = roomSize;
        if (discountPercent) roomType.discountPercent = discountPercent;
        if (basePrice !== undefined) roomType.basePrice = basePrice;
        if (breakfastPrice !== undefined)
            roomType.breakfastPrice = breakfastPrice;
        if (dinnerPrice !== undefined) roomType.dinnerPrice = dinnerPrice;
        if (allInclusivePrice !== undefined)
            roomType.allInclusivePrice = allInclusivePrice;
        if (airportPickupPrice !== undefined)
            roomType.airportPickupPrice = airportPickupPrice;

        if (totalRooms !== undefined) roomType.totalRooms = totalRooms;
        if (maxGuests !== undefined) roomType.maxGuests = maxGuests;

        if (amenities) roomType.amenities = amenities;
        if (tags) roomType.tags = tags;

        if (typeof isFeatured === "boolean") roomType.isFeatured = isFeatured;
        if (status) roomType.status = status;

        // Only replace images/videos if provided
        if (images) roomType.images = images;
        if (videos) roomType.videos = videos;

        // Ensure hotelId exists
        if (!roomType.hotelId) {
            const hotel = await getOrCreateDefaultHotel();
            roomType.hotelId = hotel?._id as string;
        }

        await roomType.save();

        const populated = await roomType.populate([
            { path: "images" },
            { path: "videos" },
            { path: "addedBy", select: "fullName role email" },
            { path: "hotelId" },
        ]);

        return res.status(200).json({
            message: "Room type updated successfully",
            data: populated,
        });
    } catch (error) {
        console.log("UPDATE ROOM TYPE ERROR:", error);
        next(error);
    }
};

export const updateRoomTypePriceChangeRequest: RequestHandler = async (
    req,
    res,
    next,
) => {
    const id = req.params.id as string;
    const adminRole = req.admin?.role; // Assuming role is in your JWT/Middleware
    const adminId = (req as any).admin?._id;

    try {
        const roomType = await RoomTypes.findById(id);
        if (!roomType)
            return res.status(404).json({ message: "Room type not found" });

        const {
            basePrice,
            breakfastPrice,
            dinnerPrice,
            allInclusivePrice,
            // ... other non-price fields
        } = req.body;

        const priceFields = {
            basePrice,
            breakfastPrice,
            dinnerPrice,
            allInclusivePrice,
        };
        const hasPriceUpdate = Object.values(priceFields).some(
            (val) => val !== undefined,
        );

        if (hasPriceUpdate) {
            if (adminRole === "super-admin") {
                // Super Admin: Update directly
                if (basePrice !== undefined) roomType.basePrice = basePrice;
                if (breakfastPrice !== undefined)
                    roomType.breakfastPrice = breakfastPrice;
                if (dinnerPrice !== undefined)
                    roomType.dinnerPrice = dinnerPrice;
                if (allInclusivePrice !== undefined)
                    roomType.allInclusivePrice = allInclusivePrice;

                // Clear any existing pending requests
                roomType.pendingPriceChange = { status: "none" };
            } else {
                // Staff/Admin: Create a Request
                roomType.pendingPriceChange = {
                    ...priceFields,
                    requestedBy: adminId,
                    status: "pending",
                };

                // Remove prices from the main update so they aren't changed yet
                delete req.body.basePrice;
                delete req.body.breakfastPrice;
                delete req.body.dinnerPrice;
                delete req.body.allInclusivePrice;
            }
        }

        // Apply all other non-price updates (name, description, etc.) normally
        Object.assign(roomType, req.body);

        await roomType.save();

        return res.status(200).json({
            message:
                adminRole === "super-admin" || !hasPriceUpdate
                    ? "Room type updated successfully"
                    : "Price change request submitted for Super Admin approval",
            data: roomType,
        });
    } catch (error) {
        next(error);
    }
};

export const acceptRejectPriceChange: RequestHandler = async (
    req,
    res,
    next,
) => {
    try {
        const { id } = req.params;
        const { action } = req.body; // "accepted" or "rejected"

        const roomType = await RoomTypes.findById(id);
        if (!roomType || roomType.pendingPriceChange?.status !== "pending") {
            return res
                .status(400)
                .json({ message: "No pending price request found" });
        }

        if (action === "accepted") {
            const pending = roomType.pendingPriceChange;
            if (pending.basePrice !== undefined)
                roomType.basePrice = pending.basePrice;
            if (pending.breakfastPrice !== undefined)
                roomType.breakfastPrice = pending.breakfastPrice;
            if (pending.dinnerPrice !== undefined)
                roomType.dinnerPrice = pending.dinnerPrice;
            if (pending.allInclusivePrice !== undefined)
                roomType.allInclusivePrice = pending.allInclusivePrice;

            roomType.pendingPriceChange.status = "accepted";
        } else {
            roomType.pendingPriceChange.status = "rejected";
        }

        // Optional: Clear the object after approval/rejection or keep for history
        // roomType.pendingPriceChange.status = "none";

        await roomType.save();
        return res.status(200).json({ message: `Price change ${action}ed` });
    } catch (error) {
        next(error);
    }
};

export const getPendingPriceRequests: RequestHandler = async (
    req,
    res,
    next,
) => {
    try {
        // Find room types where status is specifically 'pending'
        const pendingRequests = await RoomTypes.find({
            "pendingPriceChange.status": "pending",
        })
            .populate("pendingPriceChange.requestedBy", "fullName email role")
            .populate("images")
            .populate("videos")
            .populate("hotelId", "name")
            .sort({ updatedAt: -1 }) // Show newest requests first
            .lean();

        return res.status(200).json({
            message: "Pending price changes retrieved successfully",
            count: pendingRequests.length,
            data: pendingRequests,
        });
    } catch (error) {
        next(error);
    }
};

// ----------------------
// Delete Room Type
// ----------------------
export const deleteRoomType: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;

        // -----------------------------
        // Validate ID
        // -----------------------------
        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid room type ID",
            });
        }

        // -----------------------------
        // Check if room type exists
        // -----------------------------
        const roomType = await RoomTypes.findById(id);
        if (!roomType) {
            return res.status(404).json({
                message: "Room type not found",
            });
        }

        // -----------------------------
        // Prevent delete if rooms exist
        // -----------------------------
        const existingRooms = await Room.exists({ roomTypeId: id });
        if (existingRooms) {
            return res.status(400).json({
                message:
                    "Cannot delete room type. Rooms are still assigned to this type. Delete the related rooms first",
            });
        }

        // -----------------------------
        // Prevent delete if bookings exist
        // -----------------------------
        // -----------------------------
        // Prevent delete if ACTIVE bookings exist
        // -----------------------------
        const activeBookings = await Booking.exists({
            roomTypeId: id,
            status: { $in: ["pending", "confirmed", "checked-in"] },
        });

        if (activeBookings) {
            return res.status(400).json({
                message:
                    "Cannot delete room type. There are active bookings using this room type.",
            });
        }

        // -----------------------------
        // Delete
        // -----------------------------
        await roomType.deleteOne();

        return res.status(200).json({
            message: "Room type deleted successfully",
        });
    } catch (error) {
        next(error);
    }
};
