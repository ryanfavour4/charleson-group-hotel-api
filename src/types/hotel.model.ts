import { Document } from "mongoose";

export interface IHotel extends Document {
    name: string;
    slug?: string; // e.g., "charleson-hotel"
    description?: string;
    address?: string;
    city?: string;
    logo?: string;
    state?: string;
    country?: string;
    phone?: string;
    email?: string;
    images?: string[]; // could also reference Upload IDs
    rating?: {
        average: number;
        totalReviews: number;
    };
    tags?: string[]; // e.g., "luxury", "beachfront", "family-friendly"
    status: "active" | "inactive";
    createdAt?: Date;
    updatedAt?: Date;
}
