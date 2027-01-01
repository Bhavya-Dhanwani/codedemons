// Media storage accounts: signing uploads, reading bandwidth use, switching account at 90% and moving files.
import crypto from "node:crypto";
import path from "node:path";
import env from "../config/env.config.js";
import logger from "../config/logger.config.js";
import Client from "../models/client.model.js";
import Project from "../models/project.model.js";
import Review from "../models/review.model.js";
import Storage from "../models/storage.model.js";
import { presign } from "./s3.util.js";

export const THRESHOLD = 90; // percent of bandwidth at which we move to another account

type Account = InstanceType<typeof Storage>;
const folder = () => env.IMAGEKIT_FOLDER.replace(/^\/|\/$/g, "") || "codedemons";
const basic = (user: string, pass = "") => ({ Authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64") });

async function call(url: string, init?: RequestInit) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(5 * 60 * 1000) });
    if (res.ok) return res;
    const body = await res.text().catch(() => "");
    let message = body;
    try {
        const j = JSON.parse(body);
        message = j.error?.message ?? j.message ?? body;
    } catch {
        // not JSON: show the text as it came
    }
    throw new Error(`${new URL(url).hostname} answered ${res.status}: ${String(message).slice(0, 200)}`);
}

/** Why a file didn't move, in words an admin can act on. Same cause gives the same text, so the page can group them. */
export const reason = (message: string) =>
    /\b429\b/.test(message) ? "The old account is refusing downloads (429 Too Many Requests), usually because its limit is used up. Try again after the limit resets."
        : /Error in loading \S+ - (.*)/.test(message) ? `The new account couldn't download the file from the old one (${/ - ([^-]*)$/.exec(message)?.[1] ?? "unknown error"}).`
            : message;

/** Every file stored on this account has a URL starting with this. */
export const prefix = (a: Account) =>
    a.provider === "cloudinary" ? `https://res.cloudinary.com/${a.config.cloudName}/`
        : `${String(a.provider === "r2" ? a.config.publicUrl : a.config.urlEndpoint).replace(/\/+$/, "")}/`;

const r2 = (a: Account, method: string, key: string, query?: Record<string, string>) => presign({
    method, query, host: `${a.config.accountId}.r2.cloudflarestorage.com`, path: `/${a.config.bucket}${key && "/" + key}`,
    key: a.config.accessKeyId, secret: a.config.secretAccessKey,
});

/** Where and how to upload one file. `fields` = multipart POST; no `fields` = plain PUT, file ends up at `fileUrl`. */
export function signUpload(a: Account, fileName: string): { url: string; fields?: Record<string, string>; fileUrl?: string; maxMB: { image: number; video: number } } {
    const name = fileName.replace(/[^\w.-]+/g, "-").slice(-80) || "file";
    if (a.provider === "r2") {
        const key = `${folder()}/${crypto.randomUUID().slice(0, 8)}-${name}`;
        return { url: r2(a, "PUT", key), fileUrl: prefix(a) + key, maxMB: { image: 100, video: 500 } };
    }
    if (a.provider === "cloudinary") {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = crypto.createHash("sha1").update(`folder=${folder()}&timestamp=${timestamp}${a.config.apiSecret}`).digest("hex");
        return {
            url: `https://api.cloudinary.com/v1_1/${a.config.cloudName}/auto/upload`,
            fields: { api_key: a.config.apiKey, timestamp, folder: folder(), signature },
            maxMB: { image: 10, video: 100 },
        };
    }
    const token = crypto.randomUUID();
    const expire = String(Math.floor(Date.now() / 1000) + 30 * 60);
    return {
        url: "https://upload.imagekit.io/api/v1/files/upload",
        fields: {
            token, expire, signature: crypto.createHmac("sha1", a.config.privateKey).update(token + expire).digest("hex"),
            publicKey: a.config.publicKey, folder: `/${folder()}`, fileName: name, useUniqueFileName: "true",
        },
        maxMB: { image: 25, video: 100 },
    };
}

/** Percent of the bandwidth cap used. Also the credentials check: throws if they're wrong. */
export async function usage(a: Account): Promise<number> {
    const cap = a.limitGB * 1e9;
    if (a.provider === "r2") {
        // R2 doesn't charge for downloads, so it never fills up on bandwidth
        await call(r2(a, "GET", "", { "list-type": "2", "max-keys": "1" }));
        return 0;
    }
    if (a.provider === "cloudinary") {
        const d = await (await call(`https://api.cloudinary.com/v1_1/${a.config.cloudName}/usage`, { headers: basic(a.config.apiKey, a.config.apiSecret) })).json();
        return d.credits?.used_percent ?? ((d.bandwidth?.usage ?? 0) / cap) * 100;
    }
    const now = new Date();
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const from = day(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const to = day(new Date(now.getTime() + 86_400_000)); // end date is exclusive
    const d = await (await call(`https://api.imagekit.io/v1/accounts/usage?startDate=${from}&endDate=${to}`, { headers: basic(a.config.privateKey) })).json();
    return ((d.bandwidthBytes ?? 0) / cap) * 100;
}

/** All accounts. The first time, the ImageKit keys from server/.env become the first one. */
export async function accounts() {
    if (env.IMAGEKIT_PRIVATE_KEY && env.IMAGEKIT_PUBLIC_KEY && env.IMAGEKIT_URL_ENDPOINT && !(await Storage.exists({}))) {
        await Storage.create({
            name: "ImageKit (server .env)", provider: "imagekit", active: true,
            config: { publicKey: env.IMAGEKIT_PUBLIC_KEY, privateKey: env.IMAGEKIT_PRIVATE_KEY, urlEndpoint: env.IMAGEKIT_URL_ENDPOINT },
        });
    }
    return Storage.find().sort({ createdAt: 1 });
}

export async function activate(id: unknown) {
    await Storage.updateMany({ _id: { $ne: id } }, { active: false });
    await Storage.updateOne({ _id: id }, { active: true });
}

// ---------- where media URLs live in the database ----------
async function mediaDocs() {
    const [projects, reviews, clients] = await Promise.all([Project.find(), Review.find(), Client.find()]);
    return [
        ...projects.map((doc) => ({ doc, paths: ["cover", "detail", "gallery", "video"] })),
        ...reviews.map((doc) => ({ doc, paths: ["video", "poster"] })),
        ...clients.map((doc) => ({ doc, paths: ["license.page"] })),
    ];
}

/** Copy of `value` with every string passed through `fn`. */
export const mapStrings = (value: unknown, fn: (s: string) => string): unknown =>
    typeof value === "string" ? fn(value)
        : Array.isArray(value) ? value.map((v) => mapStrings(v, fn))
            : value && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, fn)]))
                : value;

const pluck = (obj: unknown, dotted: string) => dotted.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);

/** Every distinct media URL in use. */
export async function usedUrls() {
    const urls = new Set<string>();
    for (const { doc, paths } of await mediaDocs()) {
        const plain = doc.toObject();
        for (const p of paths) mapStrings(pluck(plain, p), (s) => (s.startsWith("https://") && urls.add(s), s));
    }
    return [...urls];
}

// ponytail: reloads every media document per moved file; fine for a studio site, index the URLs if it grows to thousands
async function replaceUrl(from: string, to: string) {
    for (const { doc, paths } of await mediaDocs()) {
        const plain = doc.toObject();
        for (const p of paths) {
            let changed = false;
            const next = mapStrings(pluck(plain, p), (s) => (s === from ? ((changed = true), to) : s));
            if (changed) { doc.set(p, next); doc.markModified(p); }
        }
        if (doc.isModified()) await doc.save();
    }
}

/** Copy one file onto `to` and return its new URL. ImageKit and Cloudinary fetch it themselves. */
async function copy(url: string, from: Account, to: Account) {
    // ImageKit re-compresses on delivery unless asked for the original
    const source = from.provider === "imagekit" ? `${url.split("?")[0]}?tr=orig-true` : url;
    const name = decodeURIComponent(path.basename(new URL(url).pathname));
    const target = signUpload(to, name);
    if (target.fields) {
        const form = new FormData();
        for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
        form.append("file", source);
        const d = await (await call(target.url, { method: "POST", body: form })).json();
        return String(d.secure_url ?? d.url);
    }
    const file = await call(source);
    await call(target.url, { method: "PUT", headers: { "Content-Type": file.headers.get("content-type") ?? "application/octet-stream" }, body: await file.arrayBuffer() });
    return target.fileUrl!;
}

// ---------- moving files ----------
// ponytail: one job at a time, progress kept in memory; press the button again after a restart (done files are skipped)
export const job = { running: false, to: "", done: 0, total: 0, errors: [] as { file: string; reason: string }[] };

/** Move every file that sits on another account onto `to`. Originals are left where they are. */
export async function migrate(to: Account) {
    if (job.running) return;
    Object.assign(job, { running: true, to: to.name, done: 0, total: 0, errors: [] });
    try {
        const others = (await accounts()).filter((a) => prefix(a) !== prefix(to));
        const moves = (await usedUrls()).flatMap((url) => {
            const from = others.find((a) => url.startsWith(prefix(a)));
            return from ? [{ url, from }] : [];
        });
        job.total = moves.length;
        for (const { url, from } of moves) {
            try {
                await replaceUrl(url, await copy(url, from, to));
                job.done++;
            } catch (e) {
                job.errors.push({ file: url.split("/").pop()!, reason: reason((e as Error).message) });
                logger.error({ err: e, url }, "Moving a file failed");
            }
        }
    } catch (e) {
        job.errors.push({ file: "", reason: reason((e as Error).message) });
        logger.error({ err: e }, "Migration failed");
    } finally {
        job.running = false;
    }
}

// ---------- the 90% switch ----------
async function runCheck() {
    const all = await accounts();
    for (const a of all) {
        try {
            a.percent = await usage(a);
            a.error = "";
        } catch (e) {
            a.error = (e as Error).message;
        }
        a.checkedAt = new Date();
        await a.save();
    }
    const current = all.find((a) => a.active);
    if (!current || current.percent < THRESHOLD) return;
    const next = all.find((a) => !a.active && !a.error && a.percent < THRESHOLD);
    if (!next) return void logger.warn(`${current.name} is at ${Math.round(current.percent)}% and no other account has room`);
    logger.warn(`${current.name} is at ${Math.round(current.percent)}%, switching to ${next.name}`);
    await activate(next._id);
    current.active = false;
    next.active = true;
    void migrate(next); // in the background
}

let checking: Promise<void> | null = null;
export const checkUsage = () => (checking ??= runCheck().finally(() => { checking = null; }));

/** The account new uploads go to; re-checks usage first when the last check is old. */
export async function activeAccount() {
    let all = await accounts();
    const old = all.find((a) => a.active);
    if (old && Date.now() - (old.checkedAt?.getTime() ?? 0) > 10 * 60 * 1000) {
        await checkUsage();
        all = await accounts();
    }
    return all.find((a) => a.active);
}

export function startStorageWatch() {
    const run = () => checkUsage().catch((err) => logger.error({ err }, "Storage check failed"));
    setTimeout(run, 30_000);
    setInterval(run, 30 * 60 * 1000);
}
