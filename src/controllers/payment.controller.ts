import { Request, Response } from "express";
import { PaymentMethod } from "../models/payment";
import * as paymentService from "../services/payment.service";
import { paymentService as paymentGatewayService } from "../payment/PaymentServiceFactory";
import { getEnv } from "../utils/env";

declare global {
  namespace Express {
    interface User {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      phoneNumber?: string;
    }
  }
}

export const initializePayment = async (req: Request, res: Response) => {
  try {
    const { amount, method, relatedTo, description, metadata } = req.body;

    const payment = await paymentService.createPayment({
      amount,
      method,
      paidBy: req.user.id,
      paidByModel: "User",
      relatedTo,
      description,
      metadata,
      ipAddress: req.ip,
    });

    const result = await paymentService.initializePayment(payment.id);

    res.json({
      success: true,
      data: {
        ...result,
        paymentId: payment.id,
      },
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const verifyPayment = async (req: Request, res: Response) => {
  try {
    const {  method, tx_ref } = req.query;
    
    const payment = await paymentService.verifyPayment(
      tx_ref as string,
      method as PaymentMethod
    );

    res.json({
      success: true,
      data: payment,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const getPayment = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const payment = await paymentService.getPaymentById(id, req.user.id);

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found",
      });
    }

    res.json({
      success: true,
      data: payment,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyPayments = async (req: Request, res: Response) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    console.log(req.user.id);

    const result = await paymentService.getUserPayments(
      req.user.id,
      Number(page),
      Number(limit)
    );

    res.json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const handleWebhook = async (req: Request, res: Response) => {
  try {
    const signature = req.headers['verif-hash'] as string;
    const method = req.query.provider as PaymentMethod || 'flutterwave';
    
    // Validate webhook signature
    if (method === 'flutterwave') {
      const secretHash = getEnv('FLUTTERWAVE_WEBHOOK_SECRET_HASH');
      if (secretHash && signature !== secretHash) {
        console.log({secretHash, signature})
        console.error('Invalid webhook signature');
        return res.status(401).json({ status: 'error', message: 'Invalid signature' });
      }
    }

    const payload = req.body;
    
    // Handle different webhook events
    switch (payload.event) {
      case 'charge.completed':
      case 'payment.completed':
        const reference = payload.data.tx_ref || payload.data.reference;
        if (reference) {
          await paymentService.verifyPayment(reference, method);
        }
        break;
        
      case 'charge.failed':
        // Handle failed payment
        console.error('Payment failed:', payload.data);
        break;
        
      default:
        console.log('Unhandled webhook event:', payload.event);
    }

    res.status(200).json({ status: 'success' });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ 
      status: 'error', 
      message: error instanceof Error ? error.message : 'Internal server error' 
    });
  }
};
