import "express";
import { IUser } from "./user.model";

declare global {
    namespace Express {
        interface Request {
            useragent?: import("express-useragent").Details;
            user?: IUser;
        }
    }
}

