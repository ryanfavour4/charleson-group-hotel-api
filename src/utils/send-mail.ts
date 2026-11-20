import { getEnv } from "#src/utils/env";
// import nodemailer from "nodemailer";

interface MailOptions {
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

const resend = new Resend(getEnv("RESEND_API_KEY"));

export default async function sendMail({ to, subject, html }: MailOptions) {
    try {
        const { data, error } = await resend.emails.send({
            from: `Charleson Luxury Hotel <${getEnv("SMTP_USER")}>`,
            to,
            subject,
            html,
        });

        if (error) {
            console.error("❌ Error sending email:", error);
            throw new Error(error.message);
        }

        console.log("📧 Email sent:", data?.id);
        return data;
    } catch (err) {
        console.error("❌ Email failed:", err);
        throw err;
    }
}
