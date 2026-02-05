import axios from 'axios';
import { getEnv } from '../../utils/env';

interface FlutterwaveInitiateRequest {
  tx_ref: string;
  amount: number;
  currency: string;
  payment_options: string;
  redirect_url: string;
  customer: {
    email: string;
    name?: string;
    phone_number?: string;
  };
  customizations?: {
    title?: string;
    description?: string;
    logo?: string;
  };
  meta?: Record<string, any>;
}

interface FlutterwaveResponse {
  status: string;
  message: string;
  data: {
    link: string;
  };
}

export class FlutterwaveGateway {
  private readonly baseUrl: string;
  private readonly publicKey: string;
  private readonly secretKey: string;
  private readonly encryptionKey: string;
  private readonly redirectUrl: string;

  constructor() {
    this.baseUrl = getEnv('FLUTTERWAVE_BASE_URL') || 'https://api.flutterwave.com/v3';
    this.publicKey = getEnv('FLUTTERWAVE_PUBLIC_KEY') || '';
    this.secretKey = getEnv('FLUTTERWAVE_SECRET_KEY') || '';
    this.encryptionKey = getEnv('FLUTTERWAVE_ENCRYPTION_KEY') || '';
    this.redirectUrl = getEnv('FLUTTERWAVE_REDIRECT_URL') || `${getEnv('APP_URL')}/api/v1/payments/verify`;
  }

  private getHeaders() {
    return {
      'Authorization': `Bearer ${this.secretKey}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  async initializePayment(data: {
    amount: number;
    currency: string;
    email: string;
    tx_ref: string;
    meta?: Record<string, any>;
    customerName?: string;
    phoneNumber?: string;
  }): Promise<{
    success: boolean;
    paymentUrl: string;
    transactionId: string;
    rawResponse: any;
  }> {
    try {
      const payload: FlutterwaveInitiateRequest = {
        tx_ref: data.tx_ref,
        amount: data.amount,
        currency: data.currency || 'NGN',
        payment_options: 'card,account,ussd,mpesa,banktransfer',
        redirect_url: this.redirectUrl,
        customer: {
          email: data.email,
          name: data.customerName,
          phone_number: data.phoneNumber,
        },
        customizations: {
          title: 'Charleson Group Hotel',
          description: 'Payment for services',
          logo: 'https://your-logo-url.com/logo.png',
        },
        meta: data.meta,
      };

      const response = await axios.post<FlutterwaveResponse>(
        `${this.baseUrl}/payments`, 
        payload,
        { headers: this.getHeaders() }
      );

      return {
        success: response.data.status === 'success',
        paymentUrl: response.data.data.link,
        transactionId: data.tx_ref,
        rawResponse: response.data,
      };
    } catch (error) {
      console.error('Flutterwave initialization error:', error.response?.data || error.message);
      throw new Error('Failed to initialize payment with Flutterwave');
    }
  }

  async verifyPayment(transactionId: string): Promise<{
    success: boolean;
    transactionId: string;
    amount: number;
    currency: string;
    status: string;
    rawResponse: any;
  }> {
    try {
      const response = await axios.get(
        `${this.baseUrl}/transactions/verify_by_reference?tx_ref=${transactionId}`,
        { headers: this.getHeaders() }
      );

      const data = response.data.data;
      
      return {
        success: data.status === 'successful',
        transactionId: data.tx_ref,
        amount: parseFloat(data.amount),
        currency: data.currency,
        status: data.status,
        rawResponse: data,
      };
    } catch (error) {
      console.error('Flutterwave verification error:', error.response?.data || error.message);
      throw new Error('Failed to verify payment with Flutterwave');
    }
  }

  validateWebhookSignature(payload: any, signature: string): boolean {
    // Flutterwave sends a signature in the header
    const hash = crypto
      .createHmac('sha256', this.secretKey)
      .update(JSON.stringify(payload))
      .digest('hex');
    
    return hash === signature;
  }
}

export const flutterwaveGateway = new FlutterwaveGateway();
