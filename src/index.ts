import "module-alias/register";
import app from "./app";
import http from "http";
import { Server } from "socket.io";
import initSocket from "./socket";
import { getEnv } from "./utils/env";
import { connectToMongo } from "./configs/mongodb";
import { scheduleCleanupUnverifiedUsers } from "./utils/cron-jobs";
import { startBookingLifecycleJobs } from "./jobs/booking";

const PORT = getEnv("PORT");

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: ["*"],
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
        allowedHeaders: ["Content-Type", "Authorization"],
    },
});

process.on("uncaughtException", (err) => {
    console.error("Uncaught Exception:", err);
    // Clean up resources if necessary
    process.exit(1); // Exit the process
});

process.on("unhandledRejection", (reason, promise) => {
    console.error("Unhandled Rejection at:", promise, "reason:", reason);
    // Clean up resources if necessary
    process.exit(1); // Exit the process
});

async function bootstrap() {
    try {
        // 1) Connect DB
        await connectToMongo();

        // 2) Start server
        server.listen(PORT, () => {
            initSocket(io);
            scheduleCleanupUnverifiedUsers();
            startBookingLifecycleJobs();
            console.log(`Server is running on port http://localhost:${PORT}`);
        });
    } catch (err) {
        console.error("Startup error:", err);
        process.exit(1);
    }
}

bootstrap();
