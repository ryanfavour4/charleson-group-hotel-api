import fs from "fs";
import path from "path";
import sendMail from "./send-mail"; // ✅ no .js for TypeScript

export default async function sendVerificationEmail(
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
