import dns from "dns";
import { getEnv } from "#src/utils/env";
import mongoose from "mongoose";

// Set reliable public DNS servers to prevent SRV lookup failures on Windows
try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch (e) {
    // Ignore if not supported in environment
}

export async function connectToMongo() {
    try {
        const conn = await mongoose.connect(getEnv("MONGODB_URI"));
        console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    } catch (err) {
        console.error("❌ MongoDB Connection Error:", err);
        process.exit(1);
    }
}
