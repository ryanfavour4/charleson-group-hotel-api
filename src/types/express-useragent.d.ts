import "express";
import { IUser } from "./user.model";
import { IAdmin } from "./admin.model";

declare global {
    namespace Express {
        interface Request {
            useragent?: import("express-useragent").Details;
            user?: IUser;
            admin?: IAdmin;
        }
    }
}

