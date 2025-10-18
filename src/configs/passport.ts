import {
    Strategy as GoogleStrategy,
    VerifyCallback,
} from "passport-google-oauth20";
import { IUser } from "#src/types/user.model";
import User from "#src/models/user";
import { getEnv } from "#src/utils/env";
import { Profile } from "passport";
import genId from "#src/utils/nanoid";
import { Request } from "express";

async function handleGoogleLogin(
    req: Request,
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
    done: VerifyCallback
) {
    try {
        const existingUser = await User.findOne({ googleId: profile.id });
        if (existingUser) return done(null, existingUser);

        const referredBy = req.session?.referredBy || "";

        const newUser: Partial<IUser> = {
            googleId: profile.id,
            email: profile.emails?.[0]?.value || "",
            fullName: profile.displayName,
            avatar: profile.photos?.[0]?.value || "",
            country: "",
            emailVerified: true,
            phone: "", // Google doesn't provide phone — leave blank or handle manually
            userId: genId(),
            referredBy: referredBy,
            wallet: {
                bonus: 0,
            },
        };

        const user = await User.create(newUser);
        return done(null, user);
    } catch (error) {
        console.error("Error in Google login:", error);
        return done(error, false);
    }
}

export const googleStrategy = new GoogleStrategy(
    {
        clientID: getEnv("GOOGLE_CLIENT_ID"),
        clientSecret: getEnv("GOOGLE_CLIENT_SECRET"),
        callbackURL: `${getEnv("API_BASEURL")}/api/v1/auth/google/callback`,
        passReqToCallback: true,
    },
    handleGoogleLogin
);
