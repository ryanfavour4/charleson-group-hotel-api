import { Document, Types } from "mongoose";

export interface IRoomTypes extends Document {
    name: string;
    description?: string;
    amenities: string[]; // ["AC", "WiFi", "TV"]
    bedType: string; // Twin Queen Sized Bed
    roomSize: string; // 85sqm
    images: string[];
    videos?: string[];
    discountPercent: number; // 1 -100  e.g. 10 means 10%
    basePrice: number; // 55643

    breakfastPrice: number;
    dinnerPrice: number;
    allInclusivePrice: number;
    airportPickupPrice: number;

    unitCount: number; // number of rooms tied with the room type e.g 5 but changes when each room is booked
    totalRooms: number; // number of rooms tied with the room type e.g 5 never changes even when room is booked only when rooms are added or deleted
    slug?: string; // appending of the name with hyphenated format e.g (twin-bed-deluxe)
    maxGuests: number; // 8 in most cases i guess but can differ or lessen
    isFeatured?: boolean; // highlight that room with some special badge from the figma design
    tags?: string[]; // ["sea view", "balcony", "luxury"]
    hotelId?: string; // we will default to 1 or something strongly tied to charleson hotel
    rating: {
        average: number;
        totalReviews: number;
    };
    // Note: list of users who reviewed it belongs to a separate model: RoomTypeReviews
    likes: number;
    // Note: list of users who liked it belongs to a separate model: RoomTypeLike
    addedBy?: string; // reference to Admin

    status: "active" | "inactive"; // room type availability
    bookingAvailability: "available" | "fully-booked";

    // Add these to your roomTypeSchema
    pendingPriceChange?: {
        basePrice?: number;
        breakfastPrice?: number;
        dinnerPrice?: number;
        allInclusivePrice?: number;
        airportPickupPrice?: number;
        discountPercent?: number;
        requestedBy?: Types.ObjectId;
        requestedAt?: Date;
        reviewedBy?: Types.ObjectId;
        reviewedAt?: Date;
        previousBasePrice?: number;
        status?: "none" | "pending" | "accepted" | "rejected";
    };
    // _id: string;
    // createdAt: Date;
    // updatedAt: Date;
}
