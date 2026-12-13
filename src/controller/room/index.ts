// controllers/room.ts
import { RequestHandler } from "express";
import mongoose, { Types } from "mongoose";
import Room from "#src/models/room";
import RoomType from "#src/models/room-type"; // your model
import genId from "#src/utils/nanoid";
import { getOrCreateDefaultHotel } from "../hotel";

// Create a room
export const createRoom: RequestHandler = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { roomNumber, roomTypeId, floor, notes } = req.body;

        const hotel = await getOrCreateDefaultHotel();

        if (!roomNumber || !roomTypeId) {
            await session.abortTransaction();
            session.endSession();
            return res
                .status(400)
                .json({ message: "roomNumber and roomTypeId required" });
        }

        // ensure roomType exists
        const roomType = await RoomType.findById(roomTypeId).session(session);
        if (!roomType) {
            await session.abortTransaction();
            session.endSession();
            return res.status(400).json({ message: "Invalid roomTypeId" });
        }

        // create room
        const room = await Room.create(
            [
                {
                    roomNumber,
                    roomCode: genId(),
                    roomTypeId,
                    hotelId: hotel._id,
                    floor,
                    notes,
                },
            ],
            { session }
        );

        // update roomType totals (totalRooms and unitCount)
        // decide on your fields: here we increment totalRooms and unitCount
        roomType.totalRooms = (roomType.totalRooms || 0) + 1;
        roomType.unitCount = (roomType.unitCount ?? 0) + 1;
        await roomType.save({ session });

        await session.commitTransaction();
        session.endSession();

        // populate the room type id here
        const populate = await room[0].populate("roomTypeId");

        return res
            .status(201)
            .json({ message: "Room created", room: populate });
    } catch (err: any) {
        if (err.code === 11000) {
            return res
                .status(400)
                .json({ message: "Room number already exists in this hotel" });
        }
        await session.abortTransaction().catch(() => {});
        session.endSession();
        next(err);
    }
};

// Update a room
export const updateRoom: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!Types.ObjectId.isValid(id))
            return res.status(400).json({ message: "Invalid id" });

        const allowed = [
            "roomNumber",
            "floor",
            "isAvailable",
            "status",
            "notes",
            "roomTypeId",
            "hotelId",
        ];

        const updates: any = {};

        Object.keys(req.body).forEach((k) => {
            if (allowed.includes(k)) updates[k] = (req.body as any)[k];
        });

        // If changing roomTypeId, adjust counts carefully (optional: require admin)
        const prev = await Room.findById(id);
        if (!prev) return res.status(404).json({ message: "Room not found" });

        // Track last human actor only when operational status genuinely changes
        if (updates.status !== undefined && updates.status !== prev.status) {
            const validStatuses = ["active", "maintenance", "dirty", "inactive"];
            if (!validStatuses.includes(updates.status)) {
                return res.status(400).json({ message: "Invalid room status" });
            }
            updates.statusChangedBy = (req.admin as any)?._id || null;
        } else {
            delete updates.status;
        }

        // if roomTypeId changes, update both old and new RoomType totals in a transaction
        if (
            updates.roomTypeId &&
            updates.roomTypeId.toString() !== prev.roomTypeId.toString()
        ) {
            const session = await mongoose.startSession();
            session.startTransaction();
            try {
                const oldType = await RoomType.findById(
                    prev.roomTypeId
                ).session(session);

                const newType = await RoomType.findById(
                    updates.roomTypeId
                ).session(session);

                if (!newType) {
                    await session.abortTransaction();
                    session.endSession();
                    return res
                        .status(400)
                        .json({ message: "New roomTypeId invalid" });
                }

                // decrement old counters
                if (oldType) {
                    oldType.totalRooms = Math.max(
                        0,
                        (oldType.totalRooms || 1) - 1
                    );
                    oldType.unitCount = Math.max(
                        0,
                        (oldType.unitCount ?? 1) - (prev.isAvailable ? 1 : 0)
                    );
                    await oldType.save({ session });
                }

                // increment new counters
                newType.totalRooms = (newType.totalRooms || 0) + 1;
                newType.unitCount =
                    (newType.unitCount ?? 0) + (prev.isAvailable ? 1 : 0);
                await newType.save({ session });

                const updated = await Room.findByIdAndUpdate(
                    id,
                    { $set: updates },
                    { new: true, session }
                )
                    .populate("roomTypeId")
                    .populate("statusChangedBy", "fullName role")
                    .lean();
                await session.commitTransaction();
                session.endSession();
                return res
                    .status(200)
                    .json({ message: "Room updated", room: updated });
            } catch (err) {
                await session.abortTransaction().catch(() => {});
                session.endSession();
                return next(err);
            }
        }

        // Simple update if roomTypeId not changed
        const updatedSimple = await Room.findByIdAndUpdate(
            id,
            { $set: updates },
            { new: true }
        )
            .populate("roomTypeId")
            .populate("statusChangedBy", "fullName role")
            .lean();
        return res
            .status(200)
            .json({ message: "Room updated", room: updatedSimple });
    } catch (err) {
        next(err);
    }
};

// Delete a room
export const deleteRoom: RequestHandler = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const { id } = req.params;

        if (!Types.ObjectId.isValid(id)) {
            await session.abortTransaction();
            session.endSession();
            return res.status(400).json({ message: "Invalid id" });
        }

        const room = await Room.findById(id).session(session);
        if (!room) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ message: "Room not found" });
        }

        // adjust roomType counts
        const roomType = await RoomType.findById(room.roomTypeId).session(
            session
        );
        if (roomType) {
            roomType.totalRooms = Math.max(0, (roomType.totalRooms || 1) - 1);
            // if room was available, unitCount should reflect available units
            roomType.unitCount = Math.max(
                0,
                (roomType.unitCount ?? 0) - (room.isAvailable ? 1 : 0)
            );
            await roomType.save({ session });
        }

        await room.deleteOne({ session });

        await session.commitTransaction();
        session.endSession();
        return res.status(200).json({ message: "Room deleted" });
    } catch (err) {
        await session.abortTransaction().catch(() => {});
        session.endSession();
        next(err);
    }
};

// Get room by ID
export const getRoomById: RequestHandler = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!Types.ObjectId.isValid(id))
            return res.status(400).json({ message: "Invalid id" });

        const room = await Room.findById(id)
            .populate("roomTypeId")
            .populate("statusChangedBy", "fullName role")
            .lean();
        if (!room) return res.status(404).json({ message: "Room not found" });
        return res
            .status(200)
            .json({ message: "Room fetched successfully", room });
    } catch (err) {
        next(err);
    }
};

// List rooms (with optional filters)
export const getAllRooms: RequestHandler = async (req, res, next) => {
    try {
        const {
            roomTypeId,
            hotelId,
            isAvailable,
            status,
            page = 1,
            limit = 50,
        } = req.query;

        const pageNum = Math.max(parseInt(page as string, 10), 1);
        const limitNum = Math.max(parseInt(limit as string, 10), 1);
        const skip = (pageNum - 1) * limitNum;

        const filter: any = {};
        if (roomTypeId) filter.roomTypeId = roomTypeId;
        if (hotelId) filter.hotelId = hotelId;
        if (typeof isAvailable !== "undefined")
            filter.isAvailable = isAvailable === "true";
        if (status) filter.status = status;

        const [rooms, total] = await Promise.all([
            Room.find(filter)
                .populate("roomTypeId")
                .populate("statusChangedBy", "fullName role")
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
            Room.countDocuments(filter),
        ]);

        return res.status(200).json({
            pagination: {
                page: pageNum,
                limit: limitNum,
                totalDbRecord: total,
                totalPages: Math.ceil(total / limitNum),
            },
            rooms,
        });
    } catch (err) {
        next(err);
    }
};
