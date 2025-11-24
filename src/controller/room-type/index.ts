import RoomTypes from "#src/models/room-type";
import Upload from "#src/models/upload";
import { RequestHandler } from "express";
import mongoose from "mongoose";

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
            unitCount,
            totalRooms,
            maxGuests,
            tags = [],
            hotelId,
        } = req.body;

        // --- VALIDATION ---
        if (
            !name ||
            !bedType ||
            !roomSize ||
            !basePrice ||
            !unitCount ||
            !totalRooms ||
            !maxGuests ||
            !hotelId
        ) {
            return res.status(400).json({
                message: "Missing required fields",
            });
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

        if (existingUploads.length !== allIds.length) {
            return res.status(400).json({
                message: "One or more upload IDs do not exist",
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
            unitCount,
            totalRooms,
            maxGuests,
            tags,
            hotelId,
            addedBy: req.admin?._id, // admin middleware
            slug: name.toLowerCase().replace(/\s+/g, "-"),
        });

        const populated = await roomType.populate([
            { path: "images" },
            { path: "videos" },
            { path: "addedBy", select: "name email" },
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
