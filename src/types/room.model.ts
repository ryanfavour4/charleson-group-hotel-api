import { Schema } from "mongoose";

export interface IRoomDocument extends Document {
    roomNumber: string; // e.g. "002", "A-12"
    roomCode?: string; // optional secondary code / uid
    roomTypeId: Schema.Types.ObjectId;
    hotelId?: Schema.Types.ObjectId;
    floor?: string;
    isAvailable: boolean; // true if not currently assigned/blocked
    status: "active" | "maintenance" | "dirty" | "inactive";
    notes?: string;
    createdAt?: Date;
    updatedAt?: Date;
}
