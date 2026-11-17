import { Request, Response } from "express";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { Support } from "#src/models/support";
import sendMail from "#src/utils/send-mail";
import { getEnv } from "#src/utils/env";

// Helper to extract optional userId from request or Bearer token
const extractUserId = (req: Request): string | null => {
    let userId =
        (req.user as any)?._id?.toString() ||
        (req.user as any)?.id?.toString() ||
        req.body?.userId ||
        null;

    if (!userId && req.headers.authorization?.startsWith("Bearer ")) {
        try {
            const token = req.headers.authorization.split(" ")[1];
            const decoded: any = jwt.verify(token, getEnv("JWT_SECRET"));
            if (decoded?.id || decoded?._id) {
                userId = (decoded.id || decoded._id).toString();
            }
        } catch {
            // Token is optional, ignore invalid or expired tokens
        }
    }

    if (userId && !mongoose.isValidObjectId(userId)) {
        userId = null;
    }

    return userId;
};

// 🔹 CONTACT FORM (ALWAYS EMAIL)
export const createContactRequest = async (req: Request, res: Response) => {
    try {
        const { name, email, message, subject, phone } = req.body;
        const userId = extractUserId(req);

        if (!email || !message) {
            return res
                .status(400)
                .json({ message: "Email and message are required" });
        }

        const support = await Support.create({
            type: "contact",
            name,
            email,
            message,
            subject: subject || "General Inquiry",
            phone,
            userId,
        });

        // ✅ SEND EMAIL TO BUSINESS (Fails gracefully if unconfigured or network unavailable)
        const contactRecipient =
            process.env.SUPPORT_EMAIL || process.env.SMTP_USER;
        if (contactRecipient) {
            try {
                await sendMail({
                    to: contactRecipient,
                    subject: subject || "New Contact Request",
                    html: `
        <h2>New Contact Message</h2>
        <p><strong>Name:</strong> ${name || "N/A"}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Phone:</strong> ${phone || "N/A"}</p>
        <p><strong>Subject:</strong> ${subject || "General Inquiry"}</p>
        <p><strong>Message:</strong></p>
        <p>${message}</p>
      `,
                });
            } catch (mailErr) {
                console.error(
                    "Contact form notification email dispatch failed:",
                    mailErr,
                );
            }
        } else {
            console.warn(
                "SUPPORT_EMAIL or SMTP_USER is not configured. Contact request was saved to database, email notification skipped.",
            );
        }

        return res.status(201).json({
            message: "Message sent successfully",
            data: support,
        });
    } catch (err) {
        console.error("createContactRequest error:", err);
        return res
            .status(500)
            .json({ message: "Unable to submit contact request" });
    }
};

// 🔹 ISSUE REPORT (SMART + FLEXIBLE)
export const createIssueRequest = async (req: Request, res: Response) => {
    try {
        const { name, email, phone, message, subject, bookingId } = req.body;
        const userId = extractUserId(req);

        if (!email || !message) {
            return res
                .status(400)
                .json({ message: "Email and message are required" });
        }

        const validBookingId =
            bookingId && mongoose.isValidObjectId(bookingId) ? bookingId : null;
        const formattedSubject =
            !validBookingId && bookingId
                ? `${subject || "Issue Report"} [Ref: ${bookingId}]`
                : subject || "Issue Report";

        const support = await Support.create({
            type: "issue",
            name,
            email,
            phone,
            message,
            subject: formattedSubject,
            bookingId: validBookingId,
            userId,
        });

        // ✅ OPTIONAL: notify support team (Fails gracefully if unconfigured or network unavailable)
        const issueRecipient =
            process.env.SUPPORT_EMAIL || process.env.SMTP_USER;
        if (issueRecipient) {
            try {
                await sendMail({
                    to: issueRecipient,
                    subject: `🚨 Issue Reported${bookingId ? " (Booking Related)" : ""}`,
                    html: `
        <h2>Issue Report</h2>
        <p><strong>Name:</strong> ${name || "N/A"}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Phone:</strong> ${phone || "N/A"}</p>
        <p><strong>Subject:</strong> ${subject || "Issue Report"}</p>
        <p><strong>Booking ID:</strong> ${bookingId || "N/A"}</p>
        <p><strong>Message:</strong></p>
        <p>${message}</p>
      `,
                });
            } catch (mailErr) {
                console.error(
                    "Issue report notification email dispatch failed:",
                    mailErr,
                );
            }
        } else {
            console.warn(
                "SUPPORT_EMAIL or SMTP_USER is not configured. Issue request was saved to database, email notification skipped.",
            );
        }

        return res.status(201).json({
            message: "Issue reported successfully",
            data: support,
        });
    } catch (err) {
        console.error("createIssueRequest error:", err);
        return res
            .status(500)
            .json({ message: "Unable to submit issue report" });
    }
};

// 🔹 GET ALL SUPPORT REQUESTS (ADMIN ONLY)
export const getSupportRequests = async (req: Request, res: Response) => {
    try {
        const {
            type,
            status,
            email,
            userId,
            bookingId,
            page = 1,
            limit = 10,
        } = req.query;

        const query: any = {};

        // 🔍 Filters
        if (type) query.type = type;
        if (status) query.status = status;
        if (email) query.email = email;
        if (userId) query.userId = userId;
        if (bookingId) query.bookingId = bookingId;

        const skip = (Number(page) - 1) * Number(limit);

        const [data, total] = await Promise.all([
            Support.find(query)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(Number(limit))
                .populate("userId", "fullName email")
                .populate("bookingId"),
            Support.countDocuments(query),
        ]);

        return res.status(200).json({
            message: "Support requests fetched successfully",
            data,
            meta: {
                total,
                page: Number(page),
                limit: Number(limit),
                pages: Math.ceil(total / Number(limit)),
            },
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Something went wrong" });
    }
};

// 🔹 GET SUPPORT REQUESTS BY ID (ADMIN ONLY)
export const getSingleSupportRequest = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        const support = await Support.findById(id)
            .populate("userId", "fullName email")
            .populate("bookingId");

        if (!support) {
            return res
                .status(404)
                .json({ message: "Support request not found" });
        }

        return res.status(200).json({
            message: "Support request fetched successfully",
            data: support,
        });
    } catch (err) {
        return res.status(500).json({ message: "Something went wrong" });
    }
};

// 🔹 UPDATE SUPPORT REQUESTS BY ID (ADMIN ONLY)
export const updateSupportStatus = async (req: Request, res: Response) => {
    const allowedStatuses = ["open", "in-progress", "resolved"];

    try {
        const { id } = req.params;
        const { status } = req.body;

        // 🔒 Validate status
        if (!status || !allowedStatuses.includes(status)) {
            return res.status(400).json({
                message: "Invalid status value",
            });
        }

        const support = await Support.findById(id);

        if (!support) {
            return res.status(404).json({
                message: "Support request not found",
            });
        }

        // 🚫 Optional rule: don't reopen resolved tickets
        if (support.status === "resolved" && status !== "resolved") {
            return res.status(400).json({
                message: "Resolved tickets cannot be modified",
            });
        }

        support.status = status;
        await support.save();

        return res.status(200).json({
            message: "Support status updated successfully",
            data: support,
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            message: "Something went wrong",
        });
    }
};
