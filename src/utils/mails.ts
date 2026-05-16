import fs from "fs";
import path from "path";
import sendMail from "./send-mail";

export async function sendVerificationEmail(
    to: string,
    name: string,
    link: string,
) {
    const templatePath = path.join(__dirname, "../templates/verify-email.html");
    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{name}}/g, name)
        .replace(/{{link}}/g, link)
        .replace(/{{year}}/g, new Date().getFullYear().toString());

    await sendMail({
        to,
        subject: "Verify your email",
        html,
    });
}

export async function sendForgotPasswordEmail(to: string, code: string) {
    const templatePath = path.join(
        __dirname,
        "../templates/forgot-password-email.html",
    );
    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{email}}/g, to)
        .replace(/{{code}}/g, code)
        .replace(/{{year}}/g, new Date().getFullYear().toString());

    await sendMail({
        to,
        subject: "Forgot Password Reset Code",
        html,
    });
}

export async function sendBookingReminderEmail(
    to: string,
    name: string,
    checkInDate: string,
    roomType: string,
    guests: number,
) {
    const templatePath = path.join(
        __dirname,
        "../../templates/booking-reminder.html",
    );

    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{name}}/g, name)
        .replace(/{{checkInDate}}/g, checkInDate)
        .replace(/{{roomType}}/g, roomType)
        .replace(/{{guests}}/g, guests.toString())
        .replace(/{{year}}/g, new Date().getFullYear().toString());

    await sendMail({
        to,
        subject: "Your stay is coming up ✨",
        html,
    });
}

export async function sendActiveBookingReminderEmail(
    to: string,
    name: string,
    date: string,
    room: string,
    guests: number,
) {
    const templatePath = path.join(
        __dirname,
        "../templates/booking-reminder-today.html",
    );

    let html = fs.readFileSync(templatePath, "utf8");

    html = html
        .replace(/{{name}}/g, name)
        .replace(/{{date}}/g, date)
        .replace(/{{room}}/g, room)
        .replace(/{{guests}}/g, String(guests));

    await sendMail({
        to,
        subject: "Your stay is today ✨",
        html,
    });
}

export async function sendCheckoutSurveyEmail(
    to: string,
    name: string,
    link: string,
) {
    const templatePath = path.join(
        __dirname,
        "../templates/checkout-survey.html",
    );

    let html = fs.readFileSync(templatePath, "utf8");

    html = html.replace(/{{name}}/g, name).replace(/{{link}}/g, link);

    await sendMail({
        to,
        subject: "How was your stay? We’d love your feedback ✨",
        html,
    });
}
