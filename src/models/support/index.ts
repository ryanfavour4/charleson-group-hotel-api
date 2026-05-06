import { ISupport } from "#src/types/support.model";
import { model } from "mongoose";
import { Schema } from "mongoose";

const supportSchema = new Schema<ISupport>(
    {
        type: {
            type: String,
            enum: ["contact", "issue"],
            required: true,
        },

        name: String,
        email: { type: String, required: true },
        phone: String,

        subject: String,
        message: { type: String, required: true },

        // optional linking
        userId: { type: Schema.Types.ObjectId, ref: "User" },
        bookingId: { type: Schema.Types.ObjectId, ref: "Booking" },

        status: {
            type: String,
            enum: ["open", "in-progress", "resolved"],
            default: "open",
        },
    },
    { timestamps: true },
);

export const Support = model("Support", supportSchema);
