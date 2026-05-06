import { IUser } from "#src/types/user.model";
import { getEnv } from "#src/utils/env";
import { generateToken } from "#src/utils/jwt";
import { Router } from "express";
import passport from "passport";

const router = Router();

router.get(
    "/",
    (req, _res, next) => {
        const referredBy = req.query.referredBy;
        const redirect = req.query.redirect; // ✅ ADD THIS

        if (referredBy) req.session.referredBy = referredBy;
        if (redirect) req.session.redirect = redirect; // ✅ SAVE
        console.log("STEP 1 redirect:", redirect);
        console.log("STEP 1 sessionID:", req.sessionID);
        console.log("STEP 1 session:", req.session);
        next();
    },
    passport.authenticate("google", { scope: ["profile", "email"] }),
);

router.get(
    "/callback",
    passport.authenticate("google", {
        session: false, // since you're likely using JWT, not sessions
        failureRedirect: `${getEnv("CLIENT_BASEURL")}/auth/google?status=failed`,
    }),
    (req, res) => {
        // TODO: generate JWT and redirect to frontend
        const user = req.user as IUser & Document;

        if (!user)
            return res.status(401).json({ message: "Authentication failed" });

        console.log("STEP 2 sessionID:", req.sessionID);
        console.log("STEP 2 session:", req.session);
        console.log("STEP 2 redirect:", req.session?.redirect);

        // TODO: FIND OUT THE RESPONSE USER AND SAVE JUST THE MONGO ID
        const token = generateToken({
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            userId: user.userId,
        });

        // Redirect to frontend with token in query
        // ✅ GET REDIRECT FROM SESSION
        const redirect = req.session.redirect;

        // optional: clean it up
        delete req.session.redirect;

        // ✅ BUILD FINAL URL
        const redirectUrl = redirect
            ? `${getEnv("CLIENT_BASEURL")}/auth/google?status=success&token=${token}&redirect=${encodeURIComponent(redirect)}`
            : `${getEnv("CLIENT_BASEURL")}/auth/google?status=success&token=${token}`;

        res.redirect(redirectUrl);
    },
);

export default router;
