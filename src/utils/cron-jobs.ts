import cron from "node-cron";
import fs from "fs";
import path from "path";
import User from "#src/models/user";
import { subDays } from "date-fns";
import { isDevEnv } from "./isDev";

const isDev = isDevEnv();

export const scheduleCleanupUnverifiedUsers = () => {
    cron.schedule("0 0 * * *", async () => {
        const sevenDaysAgo = subDays(new Date(), 7);

        const result = await User.deleteMany({
            emailVerified: false,
            verifyToken: { $ne: null },
            createdAt: { $lt: sevenDaysAgo },
        });

        console.log(`🧹 Deleted ${result.deletedCount} unverified users`);
    });

    // midnight: wipe src/dumps as well
    cron.schedule("0 0 * * *", () => {
        const dumpDir = path.join(
            process.cwd(),
            isDev ? "src/dumps" : "dist/dumps"
        );
        if (fs.existsSync(dumpDir)) {
            const files = fs.readdirSync(dumpDir);
            for (const file of files) {
                fs.unlinkSync(path.join(dumpDir, file));
            }
            console.log("🧹 Cleared dumps folder");
        }
    });
};
