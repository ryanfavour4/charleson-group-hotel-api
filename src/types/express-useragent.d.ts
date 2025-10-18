import "express";

declare global {
    namespace Express {
        interface Request {
            useragent?: import("express-useragent").Details;
        }
    }
}

