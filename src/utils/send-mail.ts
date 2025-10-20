import nodemailer from "nodemailer";

interface MailOptions {
    to: string;
    subject: string;
    html: string;
}

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com", // or your provider
    port: Number(process.env.SMTP_PORT) || 587,
    secure: false, // true for port 465, false for 587
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
    },
});

export default async function sendMail({ to, subject, html }: MailOptions) {
    await transporter.sendMail({
        from: `"No Reply" <${process.env.SMTP_USER}>`,
        to,
        subject,
        html,
    });
}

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

// ?? Using Brevo API with axios to send emails
// import axios from "axios";

// export default async function sendMail({ to, subject, html }: MailOptions) {
//     try {
//         const response = await axios.post(
//             "https://api.brevo.com/v3/smtp/email",
//             {
//                 sender: {
//                     email:
//                         process.env.SMTP_BREVO_LOGIN ||
//                         "samueledinvaltrade@gmail.com",
//                     name: "Charleson Group Hotel",
//                 },
//                 to: [{ email: to }],
//                 subject,
//                 htmlContent: html,
//             },
//             {
//                 headers: {
//                     "api-key": process.env.SMTP_BREVO_API_KEY as string,
//                     "Content-Type": "application/json",
//                 },
//             }
//         );

//         console.log("✅ Email sent via Brevo:", response.data);
//         return response.data;
//     } catch (error: any) {
//         console.error(
//             "❌ Error sending email via Brevo:",
//             error.response?.data || error.message
//         );
//         throw new Error("Failed to send email");
//     }
// }
