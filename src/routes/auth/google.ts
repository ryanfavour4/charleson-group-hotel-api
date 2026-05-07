import { IUser } from "#src/types/user.model";
import { getEnv } from "#src/utils/env";
import { generateToken } from "#src/utils/jwt";
import { Router } from "express";
import passport from "passport";

const router = Router();

// router.get(
//     "/",
//     (req, _res, next) => {
//         const referredBy = req.query.referredBy;
//         const redirect = req.query.redirect; // ✅ ADD THIS

//         if (referredBy) req.session.referredBy = referredBy;
//         if (redirect) req.session.redirect = redirect; // ✅ SAVE
//         console.log("STEP 1 REQUEST", req);
//         console.log("STEP 1 REQUEST REDIRECT", req.session.redirect);
//         next();
//     },
//     passport.authenticate("google", { scope: ["profile", "email"] }),
// );


router.get("/", (req, res, next) => {
    const referredBy = req.query.referredBy;
    const redirect = req.query.redirect;

    // ✅ keep referredBy in session if you want it later
    if (referredBy) req.session.referredBy = referredBy;

    // ✅ build state object
    const state = encodeURIComponent(
        JSON.stringify({
            redirect: redirect || "/",
        }),
    );

    console.log("REDIRECTS FROM GETS SLASH",redirect)
    
    // 👉 manually call passport with dynamic state
    passport.authenticate("google", {
        scope: ["profile", "email"],
        state,
    })(req, res, next);
});

router.get(
    "/callback",
    passport.authenticate("google", {
        session: false,
        failureRedirect: `${getEnv("CLIENT_BASEURL")}/auth/google?status=failed`,
    }),
    (req, res) => {
        const user = req.user as IUser & Document;

        if (!user) {
            return res.status(401).json({ message: "Authentication failed" });
        }

        const token = generateToken({
            id: user._id,
            email: user.email,
            fullName: user.fullName,
            userId: user.userId,
        });

        // ✅ get redirect from state
        let redirect = "/";

        try {
            const state = req.query.state as string;
            if (state) {
                const parsed = JSON.parse(decodeURIComponent(state));
                redirect = parsed.redirect || "/";
            }
        } catch (err) {
            console.error("State parse error:", err);
        }
        
        // 🔒 safety check
        if (!redirect.startsWith("/")) {
            redirect = "/";
        }
        
        console.log("REDIRECTS FROM CALLBACK SLASH",redirect)

        const redirectUrl = `${getEnv(
            "CLIENT_BASEURL",
        )}/auth/google?status=success&token=${token}&redirect=${encodeURIComponent(
            redirect,
        )}`;

        res.redirect(redirectUrl);
    },
);

// router.get(
//     "/callback",
//     passport.authenticate("google", {
//         session: false, // since you're likely using JWT, not sessions
//         failureRedirect: `${getEnv("CLIENT_BASEURL")}/auth/google?status=failed`,
//     }),
//     (req, res) => {
//         // TODO: generate JWT and redirect to frontend
//         const user = req.user as IUser & Document;

//         console.log("STEP 2 REQUEST", req);
//         console.log("STEP 2 REQUEST REDIRECT", req.session.redirect);

//         if (!user)
//             return res.status(401).json({ message: "Authentication failed" });

//         // TODO: FIND OUT THE RESPONSE USER AND SAVE JUST THE MONGO ID
//         const token = generateToken({
//             id: user._id,
//             email: user.email,
//             fullName: user.fullName,
//             userId: user.userId,
//         });

//         // Redirect to frontend with token in query
//         // ✅ GET REDIRECT FROM SESSION
//         const redirect = req.session.redirect;

//         // optional: clean it up
//         delete req.session.redirect;

//         // ✅ BUILD FINAL URL
//         const redirectUrl = redirect
//             ? `${getEnv("CLIENT_BASEURL")}/auth/google?status=success&token=${token}&redirect=${encodeURIComponent(redirect)}`
//             : `${getEnv("CLIENT_BASEURL")}/auth/google?status=success&token=${token}`;

//         res.redirect(redirectUrl);
//     },
// );

export default router;
