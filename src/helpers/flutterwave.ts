import axios from "axios";
import { getEnv } from "#src/utils/env";

export interface FlutterwaveInitPayload {
    amount: number;
    currency: string;
    reference: string;
    customer: {
        email: string;
        name: string;
        phoneNumber?: string;
    };
    meta?: Record<string, any>;
}

export interface FlutterwaveInitResponse {
    status: string;
    message: string;
    transactionId: string;
    link?: string;
    rawResponse: any;
}

export interface FlutterwaveVerifyResponse {
    status: string;
    message: string;
    success: boolean;
    amount: number;
    currency: string;
    rawResponse: any;
}

/**
 * Initialize a Flutterwave payment
 */
export const initFlutterwavePayment = async (
    payload: FlutterwaveInitPayload,
): Promise<FlutterwaveInitResponse> => {
    const secretKey = getEnv("FLUTTERWAVE_SECRET_KEY");
    const url = "https://api.flutterwave.com/v3/payments"; // official init endpoint

    const response = await axios.post(
        url,
        {
            tx_ref: payload.reference,
            amount: payload.amount,
            currency: payload.currency,
            redirect_url:
                `${getEnv("CLIENT_BASEURL")}/booking-confirmation` || "",
            customer: {
                email: payload.customer.email,
                name: payload.customer.name,
                phone_number: payload.customer.phoneNumber,
            },
            meta: payload.meta || {},
        },
        {
            headers: {
                Authorization: `Bearer ${secretKey}`,
                "Content-Type": "application/json",
            },
        },
    );

    const data = response.data;

    return {
        status: data.status,
        message: data.message,
        transactionId: data.data.id,
        link: data.data.link,
        rawResponse: data,
    };
};

/**
 * Verify a Flutterwave payment
 */
export const verifyFlutterwavePayment = async (
    reference: string,
): Promise<FlutterwaveVerifyResponse> => {
    const secretKey = getEnv("FLUTTERWAVE_SECRET_KEY");
    const url = `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${reference}`;

    const response = await axios.get(url, {
        headers: {
            Authorization: `Bearer ${secretKey}`,
        },
    });

    const data = response.data;

    return {
        status: data.status,
        message: data.message,
        success: data.data?.status === "successful",
        amount: data.data?.amount,
        currency: data.data?.currency,
        rawResponse: data,
    };
};
