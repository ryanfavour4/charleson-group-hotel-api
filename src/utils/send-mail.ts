import { getEnv } from "#src/utils/env";
// import nodemailer from "nodemailer";

export interface MailOptions {
    to: string;
    subject: string;
    html: string;
}

// const transporter = nodemailer.createTransport({
//     host: process.env.SMTP_HOST || "smtp.gmail.com", // or your provider
//     port: Number(process.env.SMTP_PORT) || 587,
//     secure: false, // true for port 465, false for 587
//     auth: {
//         user: process.env.SMTP_USER,
//         pass: process.env.SMTP_PASS,
//     },
// });

// export default async function sendMail({ to, subject, html }: MailOptions) {
//     await transporter.sendMail({
//         from: `"No Reply" <${process.env.SMTP_USER}>`,
//         to,
//         subject,
//         html,
//     });
// }

//?? BREVO / SENDINBLUE SMTP SETTINGS
// Use Brevo SMTP
// const transporter = nodemailer.createTransport({
//     host: process.env.SMTP_BREVO_SERVER || "smtp-relay.brevo.com",
//     port: Number(process.env.SMTP_BREVO_PORT) || 587,
//     secure: false, // Brevo uses TLS on 587
//     auth: {
//         user: process.env.SMTP_BREVO_LOGIN, // e.g. 999684001@smtp-brevo.com
//         pass: process.env.SMTP_BREVO_KEY, // Your Brevo SMTP key
//     },
// });

// export default async function sendMail({ to, subject, html }: MailOptions) {
//     try {
//         const info = await transporter.sendMail({
//             from: `"No Reply" <${process.env.SMTP_BREVO_LOGIN}>`, // can use verified domain email too
//             to,
//             subject,
//             html,
//         });

//         console.log("✅ Email sent:", info.messageId);
//         return info;
//     } catch (error) {
//         console.error("❌ Error sending email:", error);
//         throw error;
//     }
// }

import { Resend } from "resend";

export interface SafeMailResult {
    ok: boolean;
    messageId?: string;
    error?: string;
    skipped?: boolean;
}

export type MailTransportFn = (
    options: MailOptions,
) => Promise<{ id?: string } | null | undefined>;

let resendClient: Resend | null = null;
let testMailTransport: MailTransportFn | null = null;

function getResendClient(): Resend {
    if (!resendClient) {
        resendClient = new Resend(getEnv("RESEND_API_KEY"));
    }
    return resendClient;
}

/**
 * Allows automated tests to intercept outgoing emails without contacting Resend.
 */
export function setMailTransportForTest(transport: MailTransportFn | null) {
    testMailTransport = transport;
}

function maskEmailForLog(email: string): string {
    const trimmed = String(email || "").trim();
    const atIdx = trimmed.indexOf("@");
    if (atIdx <= 1) return "***";
    return `${trimmed[0]}***${trimmed.slice(atIdx)}`;
}

export default async function sendMail({ to, subject, html }: MailOptions) {
    if (testMailTransport) {
        return await testMailTransport({ to, subject, html });
    }

    try {
        const resend = getResendClient();
        const { data, error } = await resend.emails.send({
            from: `Charleson Luxury Hotel <${getEnv("SMTP_USER")}>`,
            to,
            subject,
            html,
        });

        if (error) {
            console.error("❌ Error sending email:", error.message || error);
            throw new Error(error.message || "Email provider rejected message");
        }

        console.log("📧 Email sent:", data?.id);
        return data;
    } catch (err) {
        console.error("❌ Email failed:", err instanceof Error ? err.message : err);
        throw err;
    }
}

/**
 * Non-throwing wrapper for transactional emails.
 * Logs failures with operational context without exposing credentials or secrets.
 */
export async function sendMailSafely(
    options: MailOptions,
    context?: { event?: string; entityId?: string },
): Promise<SafeMailResult> {
    try {
        const data = await sendMail(options);
        return {
            ok: true,
            messageId: data?.id,
        };
    } catch (err: any) {
        const message = err?.message || "Unknown email delivery error";
        console.error("❌ Transactional email failed", {
            event: context?.event || "unknown",
            entityId: context?.entityId || "unknown",
            recipient: maskEmailForLog(options.to),
            error: message,
        });
        return {
            ok: false,
            error: message,
        };
    }
}
