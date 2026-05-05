import "express-session";

declare module "express-session" {
    interface SessionData {
        referredBy?: string | ParsedQs | (string | ParsedQs)[];
        redirect?: string | ParsedQs | (string | ParsedQs)[];
    }
}
