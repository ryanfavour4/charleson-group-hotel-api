import jwt from "jsonwebtoken";
import { getEnv } from "./env";

export const generateToken = (payload: object) => {
    return jwt.sign(payload, getEnv("JWT_SECRET"), {
        expiresIn: "7d",
    });
};
