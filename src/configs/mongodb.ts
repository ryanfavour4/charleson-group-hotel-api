import { getEnv } from "#src/utils/env";
import mongoose from "mongoose";

export async function connectToMongo() {
    try {
        const conn = await mongoose.connect(getEnv("MONGODB_URI"));
        console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    } catch (err) {
        console.error("❌ MongoDB Connection Error:", err);
        process.exit(1);
    }
}
