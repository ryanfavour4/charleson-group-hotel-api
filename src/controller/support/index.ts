import { Request, Response } from "express";
import { Support } from "#src/models/support";
import sendMail from "#src/utils/send-mail";
import { getEnv } from "#src/utils/env";

// 🔹 CONTACT FORM (ALWAYS EMAIL)
export const createContactRequest = async (req: Request, res: Response) => {
    try {
        const { name, email, message, subject, phone } = req.body;
        const userId = (req.user as any)?._id || null;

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
            subject,
            phone,
            userId,
        });

        // ✅ SEND EMAIL TO BUSINESS
        await sendMail({
            to: getEnv("SMTP_USER"), // your company email
            subject: subject || "New Contact Request",
            html: `
        <h2>New Contact Message</h2>
        <p><strong>Name:</strong> ${name || "N/A"}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Phone:</strong> ${phone || "N/A"}</p>
        <p><strong>Message:</strong></p>
        <p>${message}</p>
      `,
        });

        return res.status(201).json({
            message: "Message sent successfully",
            data: support,
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Something went wrong" });
    }
};

// 🔹 ISSUE REPORT (SMART + FLEXIBLE)
export const createIssueRequest = async (req: Request, res: Response) => {
    try {
        const { email, message, subject, bookingId } = req.body;
        const userId = (req.user as any)?._id || null;

        if (!email || !message) {
            return res
                .status(400)
                .json({ message: "Email and message are required" });
        }

        const support = await Support.create({
            type: "issue",
            email,
            message,
            subject,
            bookingId: bookingId || null,
            userId,
        });

        // ✅ OPTIONAL: notify support team (recommended)
        await sendMail({
            to: getEnv("SUPPORT_EMAIL"),
            subject: `🚨 Issue Reported${bookingId ? " (Booking Related)" : ""}`,
            html: `
        <h2>Issue Report</h2>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Booking ID:</strong> ${bookingId || "N/A"}</p>
        <p><strong>Message:</strong></p>
        <p>${message}</p>
      `,
        });

        return res.status(201).json({
            message: "Issue reported successfully",
            data: support,
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Something went wrong" });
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
