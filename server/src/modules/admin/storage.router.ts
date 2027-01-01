// Importing modules
import express, { Request, Response } from "express";
import mongoose from "mongoose";
import z from "zod";
import Storage from "../../shared/models/storage.model.js";
import BadRequest from "../../shared/errors/BadRequest.error.js";
import NotFound from "../../shared/errors/NotFound.error.js";
import ApiError from "../../shared/utils/ApiError.util.js";
import Ok from "../../shared/responses/Ok.response.js";
import Created from "../../shared/responses/Created.response.js";
import { accounts, activate, activeAccount, checkUsage, job, migrate, prefix, signUpload, THRESHOLD, usage, usedUrls } from "../../shared/utils/storage.util.js";
import { parse } from "./admin.controller.js";

// mounted behind the admin middleware
const router = express.Router();

const s = z.string().trim().min(1, "Required").max(300);
const id = s.regex(/^[\w-]+$/, "Letters, numbers, dashes only"); // goes into hostnames and paths
const url = s.regex(/^https:\/\/[^\s"'<>?#]+$/, "Must be an https:// URL");
const base = { name: s, limitGB: z.coerce.number().positive().max(1e6).default(20) };
const accountSchema = z.discriminatedUnion("provider", [
    z.object({ ...base, provider: z.literal("imagekit"), config: z.object({ publicKey: s, privateKey: s, urlEndpoint: url }) }),
    z.object({ ...base, provider: z.literal("cloudinary"), config: z.object({ cloudName: id, apiKey: id, apiSecret: s }) }),
    z.object({ ...base, provider: z.literal("r2"), config: z.object({ accountId: id, accessKeyId: id, secretAccessKey: s, bucket: id, publicUrl: url }) }),
]);

async function find(accountId: string) {
    const account = mongoose.isValidObjectId(accountId) && (await Storage.findById(accountId));
    if (!account) throw new NotFound("Account not found");
    return account;
}

router.get("/storage", async (req: Request, res: Response) => {
    const [all, urls] = await Promise.all([accounts(), usedUrls()]);
    return Ok(res, "Storage", {
        threshold: THRESHOLD, job,
        accounts: all.map((a) => ({
            _id: a._id, name: a.name, provider: a.provider, limitGB: a.limitGB, active: a.active,
            percent: a.percent, checkedAt: a.checkedAt, error: a.error,
            files: urls.filter((u) => u.startsWith(prefix(a))).length,
        })),
    });
});

router.post("/storage", async (req: Request, res: Response) => {
    const data = parse(accountSchema, req.body);
    const existing = await accounts();
    const account = new Storage({ ...data, active: !existing.length });
    if (existing.some((a) => prefix(a) === prefix(account))) throw new BadRequest("That account is already added");
    try {
        account.percent = await usage(account);
    } catch (e) {
        throw new BadRequest(`Couldn't connect, check the details. ${(e as Error).message}`);
    }
    account.checkedAt = new Date();
    await account.save();
    return Created(res, "Account added", { _id: account._id });
});

router.post("/storage/check", async (req: Request, res: Response) => {
    await checkUsage();
    return Ok(res, "Usage checked");
});

router.post("/storage/:id/activate", async (req: Request<{ id: string }>, res: Response) => {
    await activate((await find(req.params.id))._id);
    return Ok(res, "New uploads go to this account");
});

router.post("/storage/:id/migrate", async (req: Request<{ id: string }>, res: Response) => {
    const account = await find(req.params.id);
    if (job.running) throw new ApiError(409, "Files are already being moved");
    await activate(account._id);
    void migrate(account); // runs in the background; GET /storage shows progress
    return Ok(res, "Moving files");
});

router.delete("/storage/:id", async (req: Request<{ id: string }>, res: Response) => {
    const account = await find(req.params.id);
    if (account.active) throw new BadRequest("Switch uploads to another account first");
    if ((await usedUrls()).some((u) => u.startsWith(prefix(account)))) throw new BadRequest("The site still uses files on this account. Move them first.");
    await account.deleteOne();
    return Ok(res, "Account removed");
});

// short-lived signature so the admin browser uploads straight to the active account (secrets never leave the server)
router.get("/upload-auth", async (req: Request, res: Response) => {
    const account = await activeAccount();
    if (!account) throw new ApiError(503, "Uploads need a storage account. Add one under Storage.");
    return Ok(res, "Upload auth", signUpload(account, String(req.query.name ?? "file")));
});

export default router;
