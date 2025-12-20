import { Document, Types } from "mongoose";

export interface IService extends Document {
    hotelId: Types.ObjectId;

    serviceType:
        | "bar"
        | "board-room"
        | "gym"
        | "restaurant"
        | "relaxation-center"
        | "spa"
        | "swimming";

    name: string;
    description?: string;
    images: Types.ObjectId[];

    maxCapacity?: number; // for gym, spa, swimming
    deliverable?: boolean; // restaurant / bar

    pricePerHour?: number; // spa, gym, swimming
    pricePerDay?: number; // optional future use

    items?: {
        name: string;
        description?: string;
        price: number;
        image?: Types.ObjectId;
        category?: string;
    }[];

    reviews?: {
        userId: Types.ObjectId;
        rating: number;
        comment: string;
        date: Date;
    }[];

    isActive: boolean;
}
