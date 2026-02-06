import { Types } from "mongoose";
import Payment, { IPayment, PaymentMethod, PaymentStatus } from "../models/payment";
import { paymentService } from "../payment/PaymentServiceFactory";
import { getEnv } from "../utils/env";
import mongoose from "mongoose";

// Dynamic import for ESM compatibility
// const { v4: uuidv4 } = await import('uuid');

export const createPayment = async (data: {
  amount: number;
  method: PaymentMethod;
  paidBy: Types.ObjectId;
  paidByModel: "User" | "Admin";
  relatedTo: { kind: string; item: Types.ObjectId };
  description?: string;
  metadata?: any;
  ipAddress?: string;
}) => {
  // Generate a unique reference using UUID
  const reference = `CHARLESON-${Date.now()}`;
  
  const session = await Payment.startSession();
  session.startTransaction();

  try {
    const [payment] = await Payment.create([{
      ...data,
      reference,
      status: "pending",
    }], { session });

    await session.commitTransaction();
    return payment;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const initializePayment = async (paymentId: string) => {
  const session = await Payment.startSession();
  session.startTransaction();

  try {
    const payment = await Payment.findById(paymentId).session(session);
    if (!payment) throw new Error("Payment not found");
    if (payment.status !== "pending") {
      throw new Error(`Payment is already ${payment.status}`);
    }

    payment.status = "processing";
    await payment.save({ session });

    // Get user details for payment
    const user = await mongoose.model('User').findById(payment.paidBy).lean();
    if (!user) {
      throw new Error('User not found');
    }

    // Initialize payment with Flutterwave
    const result = await paymentService.initializePayment(
      payment.method,
      {
        amount: payment.amount,
        currency: payment.currency || 'NGN',
        reference: payment.reference,
        customer: {
          email: user.email,
          name: `${user.firstName} ${user.lastName}`,
          phoneNumber: user.phoneNumber,
        },
        meta: {
          paymentId: payment.id.toString(),
          ...payment.metadata,
        },
      }
    );

    payment.paymentReference = result.transactionId;
    payment.gatewayResponse = result.rawResponse;
    await payment.save({ session });

    await session.commitTransaction();
    
    return {
      ...result,
      paymentId: payment.id,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const verifyPayment = async (reference: string, method: PaymentMethod) => {
  const session = await Payment.startSession();
  session.startTransaction();

  try {
    console.log({reference})
    const payment = await Payment.findOne({ reference })//.session(session);
    if (!payment) throw new Error("Payment not found");

    // Verify payment with Flutterwave
    const result = await paymentService.verifyPayment(method, reference);

    payment.status = result.success ? "completed" : "failed";
    payment.paidAt = result.success ? new Date() : undefined;
    payment.failureReason = result.success ? undefined : 'Payment verification failed';
    payment.amount = result.amount || payment.amount;
    payment.currency = result.currency || payment.currency;
    payment.gatewayResponse = {
      ...payment.gatewayResponse,
      verification: result.rawResponse,
    };

    await payment.save({ session });

    // If payment is successful, update the related entity
    if (result.success) {
      await updateRelatedEntity(payment, session);
    }

    await session.commitTransaction();
    return payment;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const updateRelatedEntity = async (payment: IPayment, session: any) => {
  const { relatedTo } = payment;
  
  switch (relatedTo.kind) {
    case "ServiceBooking":
      await mongoose.model("ServiceBooking").findByIdAndUpdate(
        relatedTo.item,
        { $set: { paymentStatus: "paid" } },
        { session }
      );
      break;
    case "RoomBooking":
      await mongoose.model("RoomBooking").findByIdAndUpdate(
        relatedTo.item,
        { $set: { paymentStatus: "paid" } },
        { session }
      );
      break;
    // Add more cases as needed
  }
};

export const getPaymentById = async (id: string, userId?: string) => {
  const query: any = { id: id };
  if (userId) {
    query.$or = [
      { paidBy: userId, paidByModel: "User" },
      { paidBy: userId, paidByModel: "Admin" },
    ];
  }
  return Payment.findOne(query);
};

export const getUserPayments = async (userId: string, page = 1, limit = 10) => {
  const skip = (page - 1) * limit;
  
  const [payments, total] = await Promise.all([
    Payment.find({
      $or: [
        { paidBy: userId, paidByModel: "User" },
        { paidBy: userId, paidByModel: "Admin" },
      ],
    })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments({
      $or: [
        { paidBy: userId, paidByModel: "User" },
        { paidBy: userId, paidByModel: "Admin" },
      ],
    }),
  ]);

  return {
    data: payments,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};
