import fs from "fs";
import path from "path";
import sendMail from "./send-mail";

export async function sendVerificationEmail(
    to: string,
    name: string,
    link: string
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
        "../templates/forgot-password-email.html"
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
