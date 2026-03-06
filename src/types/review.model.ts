import { Document, Types } from "mongoose";

export interface IReview extends Document {
    userId: Types.ObjectId;
    roomTypeId?: Types.ObjectId;
    serviceId?: Types.ObjectId;
    rating: number;
    comment: string;
    isDeleted: boolean;
}
