import { PaymentMethod } from "../models/payment";
import { flutterwaveGateway } from "./gateways/FlutterwaveGateway";

export interface PaymentRequest {
  amount: number;
  currency: string;
  reference: string;
  customer: {
    email: string;
    name?: string;
    phoneNumber?: string;
  };
  meta?: Record<string, any>;
}

export interface PaymentResponse {
  success: boolean;
  paymentUrl?: string;
  transactionId: string;
  rawResponse: any;
}

class PaymentService {
  async initializePayment(
    method: PaymentMethod,
    data: PaymentRequest
  ): Promise<PaymentResponse> {
    switch (method) {
      case 'flutterwave':
        return flutterwaveGateway.initializePayment({
          amount: data.amount,
          currency: data.currency,
          email: data.customer.email,
          tx_ref: data.reference,
          customerName: data.customer.name,
          phoneNumber: data.customer.phoneNumber,
          meta: data.meta,
        });
      
      // Add other payment methods here
      
      default:
        throw new Error(`Unsupported payment method: ${method}`);
    }
  }

  async verifyPayment(
    method: PaymentMethod,
    reference: string
  ) {
    switch (method) {
      case 'flutterwave':
        return flutterwaveGateway.verifyPayment(reference);
      
      // Add other payment methods here
      
      default:
        throw new Error(`Unsupported payment method: ${method}`);
    }
  }

  validateWebhook(method: PaymentMethod, payload: any, signature: string) {
    switch (method) {
      case 'flutterwave':
        return flutterwaveGateway.validateWebhookSignature(payload, signature);
      
      // Add other payment methods here
      
      default:
        throw new Error(`Unsupported payment method: ${method}`);
    }
  }
}

export const paymentService = new PaymentService();
