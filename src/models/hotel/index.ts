import { IHotel } from "#src/types/hotel.model";
import { Schema, model } from "mongoose";

const hotelSchema = new Schema<IHotel>(
    {
        name: { type: String, required: true, unique: true },
        slug: { type: String, unique: true },
        description: { type: String },
        address: { type: String },
        logo: { type: String },
        city: { type: String },
        state: { type: String },
        country: { type: String },
        phone: { type: String },
        email: { type: String },
        images: [{ type: Schema.Types.ObjectId, ref: "Upload", default: [] }],
        rating: {
            average: { type: Number, default: 0 },
            totalReviews: { type: Number, default: 0 },
        },
        tags: { type: [String], default: [] },
        status: {
            type: String,
            enum: ["active", "inactive"],
            default: "active",
        },
    },
    { timestamps: true }
);

hotelSchema.pre("save", function (next) {
    if (!this.slug && this.name) {
        this.slug = this.name.toLowerCase().replace(/\s+/g, "-");
    }
    next();
});

export default model<IHotel>("Hotel", hotelSchema);
