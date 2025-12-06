import { encryptObject } from "#src/utils/crypt";
import { Router, Request, Response } from "express";
import googleAuthRouter from "./google";
import {
    editProfile,
    forgotPassword,
    getMyReferrals,
    getUserMe,
    login,
    resendVerification,
    resetPassword,
    signup,
    submitKyc,
    verifyEmail,
    verifyResetCode,
} from "#src/controller/auth";
import { requireAuthValidation, validateSignup } from "#src/middleware/auth";
import { changePassword } from "#src/controller/auth";
import { verifyToken } from "#src/middleware/auth";
const router = Router();

const demoUsers = [
    {
        id: "45ef:a7a9:db31:e93:626d:8df2:2b21:e2d6/45",
        email: "mfosserd0@comsenz.com",
        timestamp: "1/31/2024",
        ipAddress: "218.52.43.250",
    },
    {
        id: "24c:c560:9dc:e44c:9870:dd06:1833:2dea/102",
        email: "gchaudhry1@scribd.com",
        timestamp: "6/19/2023",
        ipAddress: "97.186.239.8",
    },
    {
        id: "9589:fe89:caab:b847:a420:a579:75a:ff77/81",
        email: "psibbald2@xing.com",
        timestamp: "9/6/2023",
        ipAddress: "74.44.29.21",
    },
    {
        id: "47bd:1c32:8b17:22d6:d5f4:8166:e531:34ef/73",
        email: "achess3@answers.com",
        timestamp: "7/11/2023",
        ipAddress: "135.233.32.79",
    },
];

router.get("/", (_: Request, res: Response) => {
    res.status(200).json(encryptObject(demoUsers));
});
router.post("/kyc", requireAuthValidation, submitKyc);
router.put("/edit-profile", requireAuthValidation, editProfile);
router.get("/me", requireAuthValidation, getUserMe);
router.get("/referrals", requireAuthValidation, getMyReferrals);
router.post("/signup", validateSignup, signup);
router.get("/verify-email", verifyEmail);
router.post("/resend-verification", resendVerification);
router.post("/login", login);
router.post("/forgot-password", forgotPassword);
router.post("/verify-reset-code", verifyResetCode);
router.post("/reset-password", resetPassword);
router.post("/change-password", verifyToken, changePassword);

router.use("/google", googleAuthRouter);

export default router;
