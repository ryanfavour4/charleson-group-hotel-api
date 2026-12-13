// models/room.ts
import { IRoomDocument } from "#src/types/room.model";
import { Schema, model } from "mongoose";

const roomSchema = new Schema<IRoomDocument>(
    {
        roomNumber: { type: String, required: true }, // main human ID
        roomCode: { type: String }, // optional internal code or uid
        roomTypeId: {
            type: Schema.Types.ObjectId,
            ref: "RoomType",
            required: true,
        },
        hotelId: { type: Schema.Types.ObjectId, ref: "Hotel" },
        floor: { type: String }, // 1st floor or string (e.g. "Rooftop")
        isAvailable: { type: Boolean, default: true },
        status: {
            type: String,
            enum: ["active", "maintenance", "dirty", "inactive"],
            default: "active",
        },
        statusChangedBy: {
            type: Schema.Types.ObjectId,
            ref: "Admin",
            default: null,
        },
        notes: { type: String },
    },
    { timestamps: true },
);

roomSchema.index({ hotelId: 1, roomNumber: 1 }, { unique: true });
roomSchema.index({ roomTypeId: 1, status: 1, isAvailable: 1, hotelId: 1 });

export default model<IRoomDocument>("Room", roomSchema);
