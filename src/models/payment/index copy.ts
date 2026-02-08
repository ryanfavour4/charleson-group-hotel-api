import mongoose, { Schema, Document } from "mongoose";

export type PaymentStatus =
    | "pending"
    | "processing"
    | "completed"
    | "failed"
    | "refunded";

export type PaymentMethod =
    | "flutterwave"
    | "paypal"
    | "moniepoint"
    | "cash"
    | "bank_transfer";

export interface IPayment extends Document {
    amount: number;
    currency: string;
    reference: string;
    paymentReference?: string;
    status: PaymentStatus;
    method: PaymentMethod;
    description?: string;
    paidBy: mongoose.Types.ObjectId;
    paidByModel: "User" | "Admin";
    relatedTo: {
        kind: string;
        item: mongoose.Types.ObjectId;
    };
    paidAt?: Date;
    failureReason?: string;
    gatewayResponse?: any;
    metadata?: any;
    ipAddress?: string;
    createdAt: Date;
    updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
    {
        amount: { type: Number, required: true },
        currency: { type: String, default: "NGN" },
        reference: { type: String, required: true, unique: true },
        paymentReference: String,
        status: {
            type: String,
            enum: ["pending", "processing", "completed", "failed", "refunded"],
            default: "pending",
        },
        method: {
            type: String,
            enum: [
                "flutterwave",
                "paypal",
                "moniepoint",
                "cash",
                "bank_transfer",
            ],
            required: true,
        },
        description: String,
        // paidBy: {
        //     type: Schema.Types.ObjectId,
        //     required: true,
        //     refPath: "paidByModel",
        // },
        paidByModel: {
            type: Schema.Types.ObjectId,
            required: true,
            enum: ["User", "Admin"],
        },
        relatedTo: {
            kind: { type: String, required: true },
            item: {
                type: Schema.Types.ObjectId,
                required: true,
                refPath: "relatedTo.kind",
            },
        },
        paidAt: Date,
        failureReason: String,
        gatewayResponse: Schema.Types.Mixed,
        metadata: Schema.Types.Mixed,
        ipAddress: String,
    },
    { timestamps: true },
);

// Indexes
paymentSchema.index({ reference: 1 });
paymentSchema.index({ paymentReference: 1 });
paymentSchema.index({ "relatedTo.kind": 1, "relatedTo.item": 1 });
paymentSchema.index({ paidBy: 1, paidByModel: 1 });
paymentSchema.index({ status: 1 });

export default mongoose.model<IPayment>("Payment", paymentSchema);
