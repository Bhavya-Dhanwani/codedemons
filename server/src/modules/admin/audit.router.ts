// Importing modules
import express, { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import Client from "../../shared/models/client.model.js";
import ClientProject from "../../shared/models/clientProject.model.js";
import Deletion from "../../shared/models/deletion.model.js";
import Doc from "../../shared/models/doc.model.js";
import Invoice from "../../shared/models/invoice.model.js";
import Project from "../../shared/models/project.model.js";
import Review from "../../shared/models/review.model.js";
import Storage from "../../shared/models/storage.model.js";
import Ok from "../../shared/responses/Ok.response.js";

// mounted behind the admin middleware, before every other admin route
const router = express.Router();

// first path segment of each DELETE route -> what it removes
const TYPES: Record<string, [string, mongoose.Model<any>]> = {
    projects: ["Portfolio project", Project], reviews: ["Review", Review], clients: ["Client", Client],
    "client-projects": ["Client project", ClientProject], invoices: ["Invoice", Invoice], docs: ["Document", Doc], storage: ["Storage account", Storage],
};

router.use(async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "DELETE") return next();
    const [, segment, id] = req.path.split("/");
    const [type, model] = TYPES[segment] ?? [segment, null];
    const item = model && mongoose.isValidObjectId(id) ? await model.findById(id).lean<Record<string, any>>() : null;
    if (model && !item) return next(); // nothing there: the route answers 404

    // secrets never go into the log
    if (item) { delete item.login; delete item.config; }
    // deleting a client also deletes everything of theirs
    const related = segment === "clients" && item
        ? { documents: await Doc.find({ client: id }).lean(), invoices: await Invoice.find({ client: id }).lean(), projects: await ClientProject.find({ client: id }).lean() }
        : {};

    // written before the delete, so nothing is ever removed without a record
    const entry = await Deletion.create({
        type, name: String(item?.name || item?.title || item?.who || item?.number || id),
        admin: String(res.locals.admin ?? ""),
        // behind a proxy the visitor's address is in x-forwarded-for
        ip: String(req.headers["x-forwarded-for"] || req.ip || "").slice(0, 200),
        device: String(req.headers["x-device-id"] ?? "").slice(0, 64),
        userAgent: String(req.headers["user-agent"] ?? "").slice(0, 300),
        copy: item && { ...item, ...related },
    });
    // refused or failed deletes aren't deletes
    res.on("finish", () => { if (res.statusCode >= 300) void entry.deleteOne().catch(() => {}); });
    next();
});

// GET /api/admin/deletions - newest first
router.get("/deletions", async (req: Request, res: Response) => {
    return Ok(res, "Deletions", await Deletion.find().sort({ createdAt: -1 }).limit(200).lean());
});

export default router;
