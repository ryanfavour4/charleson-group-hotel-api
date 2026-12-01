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
            bookingAvailability,
        } = req.body;

        const hotel = await getOrCreateDefaultHotel();

        // --- AUTHORIZATION & ROLE HIERARCHY ---
        const currentAdmin = req.admin;
        const isSuperAdmin = currentAdmin?.role === "super-admin";

        if (currentAdmin?.role === "staff") {
            return res.status(403).json({
                message: "Staff members are not authorized to create room types.",
            });
        }

        // --- VALIDATION ---
        if (
            !name ||
            !bedType ||
            !roomSize ||
            basePrice === undefined ||
            !totalRooms ||
            !maxGuests
        ) {
            return res.status(400).json({
                message: "Missing required fields",
            });
        }

        if (isNaN(Number(basePrice)) || Number(basePrice) < 0) {
            return res.status(400).json({
                message: "Invalid basePrice: must be a non-negative number.",
            });
        }

        if (
            bookingAvailability !== undefined &&
            !["available", "fully-booked"].includes(bookingAvailability)
        ) {
            return res.status(400).json({
                message:
                    "Invalid bookingAvailability: must be 'available' or 'fully-booked'.",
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

        const initialStatus = isSuperAdmin ? (req.body.status || "active") : "inactive";
        const pendingPrice = isSuperAdmin
            ? { status: "none" }
            : {
                  basePrice: Number(basePrice),
                  breakfastPrice: breakfastPrice !== undefined ? Number(breakfastPrice) : undefined,
                  dinnerPrice: dinnerPrice !== undefined ? Number(dinnerPrice) : undefined,
                  allInclusivePrice: allInclusivePrice !== undefined ? Number(allInclusivePrice) : undefined,
                  airportPickupPrice: airportPickupPrice !== undefined ? Number(airportPickupPrice) : undefined,
                  discountPercent: req.body.discountPercent !== undefined ? Number(req.body.discountPercent) : 0,
                  requestedBy: currentAdmin?._id,
                  requestedAt: new Date(),
                  previousBasePrice: Number(basePrice),
                  status: "pending",
              };

        // --- CREATE ---
        const roomType = await RoomTypes.create({
            name,
            description,
            amenities,
            bedType,
            roomSize,
            images,
            videos,
            basePrice: Number(basePrice),
            breakfastPrice: breakfastPrice !== undefined ? Number(breakfastPrice) : undefined,
            dinnerPrice: dinnerPrice !== undefined ? Number(dinnerPrice) : undefined,
            allInclusivePrice: allInclusivePrice !== undefined ? Number(allInclusivePrice) : undefined,
            airportPickupPrice: airportPickupPrice !== undefined ? Number(airportPickupPrice) : undefined,
            totalRooms,
            maxGuests,
            tags,
            hotelId: hotel._id,
            addedBy: currentAdmin?._id,
            slug,
            status: initialStatus,
            bookingAvailability: bookingAvailability || "available",
            pendingPriceChange: pendingPrice,
            discountPercent: req.body.discountPercent !== undefined ? Number(req.body.discountPercent) : 0,
            isFeatured: req.body.isFeatured || false,
        });

        const populated = await roomType.populate([
            { path: "images" },
            { path: "videos" },
            { path: "addedBy", select: "fullName role email" },
            { path: "pendingPriceChange.requestedBy", select: "fullName role email" },
        ]);

        return res.status(201).json({
            message: isSuperAdmin
                ? "Room type created successfully"
                : "Room type created. Pricing is pending Super Admin approval before activation.",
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

        const normalizedRoomTypes = roomTypes.map((rt) => ({
            ...rt,
            bookingAvailability: rt.bookingAvailability || "available",
        }));

        return res.status(200).json({
            message: "Room types fetched successfully",
            data: normalizedRoomTypes,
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
            data: {
                ...roomType,
                bookingAvailability: roomType.bookingAvailability || "available",
            },
        });
    } catch (error) {
        // Error handling remains correct
        next(error);
    }
};

export const updateRoomType: RequestHandler = async (req, res, next) => {
    const id = req.params.id as string;

    // --- Validate ID Format ---
    if (!Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            message: "Invalid room type ID format.",
        });
    }

    try {
        // Find the room type first
        const roomType = await RoomTypes.findById(id);
        if (!roomType) {
            return res.status(404).json({ message: "Room type not found" });
        }

        const currentAdmin = req.admin;
        const adminRole = currentAdmin?.role;
        const adminId = currentAdmin?._id || (currentAdmin as any)?.id;
        const isSuperAdmin = adminRole === "super-admin";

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
            bookingAvailability,
            // Notice: pendingPriceChange from req.body is completely ignored to prevent direct tampering
        } = req.body;

        if (
            bookingAvailability !== undefined &&
            !["available", "fully-booked"].includes(bookingAvailability)
        ) {
            return res.status(400).json({
                message:
                    "Invalid bookingAvailability: must be 'available' or 'fully-booked'.",
            });
        }

        // Pricing validation: non-negative numbers
        if (basePrice !== undefined && (isNaN(Number(basePrice)) || Number(basePrice) < 0)) {
            return res.status(400).json({ message: "Invalid basePrice: must be a non-negative number." });
        }
        if (breakfastPrice !== undefined && (isNaN(Number(breakfastPrice)) || Number(breakfastPrice) < 0)) {
            return res.status(400).json({ message: "Invalid breakfastPrice: must be a non-negative number." });
        }
        if (dinnerPrice !== undefined && (isNaN(Number(dinnerPrice)) || Number(dinnerPrice) < 0)) {
            return res.status(400).json({ message: "Invalid dinnerPrice: must be a non-negative number." });
        }
        if (allInclusivePrice !== undefined && (isNaN(Number(allInclusivePrice)) || Number(allInclusivePrice) < 0)) {
            return res.status(400).json({ message: "Invalid allInclusivePrice: must be a non-negative number." });
        }
        if (airportPickupPrice !== undefined && (isNaN(Number(airportPickupPrice)) || Number(airportPickupPrice) < 0)) {
            return res.status(400).json({ message: "Invalid airportPickupPrice: must be a non-negative number." });
        }
        if (discountPercent !== undefined && (isNaN(Number(discountPercent)) || Number(discountPercent) < 0 || Number(discountPercent) > 100)) {
            return res.status(400).json({ message: "Invalid discountPercent: must be between 0 and 100." });
        }

        // --- Validate upload IDs ONLY if provided ---
        const allIds: string[] = [...(images || []), ...(videos || [])];

        if (allIds.length > 0) {
            const invalidIds = allIds.filter(
                (id) => !mongoose.isValidObjectId(id),
            );
            if (invalidIds.length > 0) {
                return res.status(400).json({
                    message: "Invalid image/video upload IDs",
                    invalidIds,
                });
            }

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

        // --- Price Modification Handling ---
        const requestedPricing: {
            basePrice?: number;
            breakfastPrice?: number;
            dinnerPrice?: number;
            allInclusivePrice?: number;
            airportPickupPrice?: number;
            discountPercent?: number;
        } = {};

        if (basePrice !== undefined) requestedPricing.basePrice = Number(basePrice);
        if (breakfastPrice !== undefined) requestedPricing.breakfastPrice = Number(breakfastPrice);
        if (dinnerPrice !== undefined) requestedPricing.dinnerPrice = Number(dinnerPrice);
        if (allInclusivePrice !== undefined) requestedPricing.allInclusivePrice = Number(allInclusivePrice);
        if (airportPickupPrice !== undefined) requestedPricing.airportPickupPrice = Number(airportPickupPrice);
        if (discountPercent !== undefined) requestedPricing.discountPercent = Number(discountPercent);

        // Check if any supplied pricing field differs from the currently active value in DB
        const hasPriceChange =
            (requestedPricing.basePrice !== undefined && requestedPricing.basePrice !== roomType.basePrice) ||
            (requestedPricing.breakfastPrice !== undefined && requestedPricing.breakfastPrice !== roomType.breakfastPrice) ||
            (requestedPricing.dinnerPrice !== undefined && requestedPricing.dinnerPrice !== roomType.dinnerPrice) ||
            (requestedPricing.allInclusivePrice !== undefined && requestedPricing.allInclusivePrice !== roomType.allInclusivePrice) ||
            (requestedPricing.airportPickupPrice !== undefined && requestedPricing.airportPickupPrice !== roomType.airportPickupPrice) ||
            (requestedPricing.discountPercent !== undefined && requestedPricing.discountPercent !== roomType.discountPercent);

        let priceChangeRequested = false;

        if (hasPriceChange) {
            if (isSuperAdmin) {
                // Super Admin: Direct authorized price update
                if (requestedPricing.basePrice !== undefined) roomType.basePrice = requestedPricing.basePrice;
                if (requestedPricing.breakfastPrice !== undefined) roomType.breakfastPrice = requestedPricing.breakfastPrice;
                if (requestedPricing.dinnerPrice !== undefined) roomType.dinnerPrice = requestedPricing.dinnerPrice;
                if (requestedPricing.allInclusivePrice !== undefined) roomType.allInclusivePrice = requestedPricing.allInclusivePrice;
                if (requestedPricing.airportPickupPrice !== undefined) roomType.airportPickupPrice = requestedPricing.airportPickupPrice;
                if (requestedPricing.discountPercent !== undefined) roomType.discountPercent = requestedPricing.discountPercent;

                // Clear any existing pending requests
                roomType.pendingPriceChange = { status: "none" };
            } else {
                // Non-Super Admin (Staff or Admin): Route price modifications to approval queue
                // Active room prices remain completely untouched!
                roomType.pendingPriceChange = {
                    basePrice: requestedPricing.basePrice ?? roomType.basePrice,
                    breakfastPrice: requestedPricing.breakfastPrice ?? roomType.breakfastPrice,
                    dinnerPrice: requestedPricing.dinnerPrice ?? roomType.dinnerPrice,
                    allInclusivePrice: requestedPricing.allInclusivePrice ?? roomType.allInclusivePrice,
                    airportPickupPrice: requestedPricing.airportPickupPrice ?? roomType.airportPickupPrice,
                    discountPercent: requestedPricing.discountPercent ?? roomType.discountPercent,
                    requestedBy: adminId,
                    requestedAt: new Date(),
                    previousBasePrice: roomType.basePrice,
                    status: "pending",
                };
                priceChangeRequested = true;
            }
        }

        // --- Apply non-pricing changes selectively ---
        if (name) {
            roomType.name = name;
            roomType.slug = name.toLowerCase().replace(/\s+/g, "-");
        }

        if (description !== undefined) roomType.description = description;
        if (bedType) roomType.bedType = bedType;
        if (roomSize) roomType.roomSize = roomSize;
        if (totalRooms !== undefined) roomType.totalRooms = Number(totalRooms);
        if (maxGuests !== undefined) roomType.maxGuests = Number(maxGuests);

        if (amenities) roomType.amenities = amenities;
        if (tags) roomType.tags = tags;

        if (typeof isFeatured === "boolean") roomType.isFeatured = isFeatured;

        if (status) {
            // Cannot activate room type while price approval is pending unless Super Admin
            if (status === "active" && roomType.pendingPriceChange?.status === "pending" && !isSuperAdmin) {
                return res.status(400).json({
                    message: "Cannot activate room type while a price change request is pending Super Admin approval.",
                });
            }
            roomType.status = status;
        }

        if (bookingAvailability !== undefined) {
            roomType.bookingAvailability = bookingAvailability;
        }

        if (images) roomType.images = images;
        if (videos) roomType.videos = videos;

        if (!roomType.hotelId) {
            const hotel = await getOrCreateDefaultHotel();
            roomType.hotelId = hotel?._id as string;
        }

        await roomType.save();

        const populated = await roomType.populate([
            { path: "images" },
            { path: "videos" },
            { path: "addedBy", select: "fullName role email" },
            { path: "pendingPriceChange.requestedBy", select: "fullName role email" },
            { path: "hotelId" },
        ]);

        return res.status(200).json({
            message: priceChangeRequested
                ? "Price change request submitted for Super Admin approval"
                : "Room type updated successfully",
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
    // Unify logic with updateRoomType to guarantee identical server-side price authorization
    return updateRoomType(req, res, next);
};

export const acceptRejectPriceChange: RequestHandler = async (
    req,
    res,
    next,
) => {
    try {
        const { id } = req.params;
        const { action } = req.body; // "accepted" or "rejected"

        const currentAdmin = req.admin;
        if (currentAdmin?.role !== "super-admin") {
            return res.status(403).json({
                message: "Only Super Admins are authorized to approve or reject price change requests.",
            });
        }

        if (!action || !["accepted", "rejected"].includes(action)) {
            return res.status(400).json({
                message: "Invalid action. Must be 'accepted' or 'rejected'.",
            });
        }

        if (!Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid room type ID" });
        }

        const roomType = await RoomTypes.findById(id);
        if (!roomType || roomType.pendingPriceChange?.status !== "pending") {
            return res
                .status(400)
                .json({ message: "No pending price request found" });
        }

        const adminId = currentAdmin?._id || (currentAdmin as any)?.id;

        if (action === "accepted") {
            const pending = roomType.pendingPriceChange;
            if (pending.basePrice !== undefined) roomType.basePrice = pending.basePrice;
            if (pending.breakfastPrice !== undefined) roomType.breakfastPrice = pending.breakfastPrice;
            if (pending.dinnerPrice !== undefined) roomType.dinnerPrice = pending.dinnerPrice;
            if (pending.allInclusivePrice !== undefined) roomType.allInclusivePrice = pending.allInclusivePrice;
            if (pending.airportPickupPrice !== undefined) roomType.airportPickupPrice = pending.airportPickupPrice;
            if (pending.discountPercent !== undefined) roomType.discountPercent = pending.discountPercent;

            roomType.pendingPriceChange.status = "accepted";
            roomType.pendingPriceChange.reviewedBy = adminId;
            roomType.pendingPriceChange.reviewedAt = new Date();
        } else {
            roomType.pendingPriceChange.status = "rejected";
            roomType.pendingPriceChange.reviewedBy = adminId;
            roomType.pendingPriceChange.reviewedAt = new Date();
        }

        await roomType.save();

        const populated = await roomType.populate([
            { path: "images" },
            { path: "videos" },
            { path: "addedBy", select: "fullName role email" },
            { path: "pendingPriceChange.requestedBy", select: "fullName role email" },
            { path: "pendingPriceChange.reviewedBy", select: "fullName role email" },
            { path: "hotelId" },
        ]);

        return res.status(200).json({
            message: `Price change ${action}`,
            data: populated,
        });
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
        if (req.admin?.role !== "super-admin") {
            return res.status(403).json({
                message: "Only Super Admins can view pending price requests",
            });
        }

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

        if (req.admin?.role !== "super-admin") {
            return res.status(403).json({
                message: "Only Super Admins are authorized to delete room types",
            });
        }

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
