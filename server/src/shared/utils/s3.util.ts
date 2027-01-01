// AWS Signature V4 presigned URL (all R2 needs), so no SDK dependency.
import crypto from "node:crypto";

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const hmac = (key: string | Buffer, data: string) => crypto.createHmac("sha256", key).update(data).digest();

type Presign = { method: string; host: string; path: string; key: string; secret: string; region?: string; query?: Record<string, string>; date?: Date; expires?: number };

export function presign({ method, host, path, key, secret, region = "auto", query = {}, date = new Date(), expires = 900 }: Presign) {
    const time = date.toISOString().replace(/[-:]|\.\d{3}/g, "");
    const day = time.slice(0, 8);
    const scope = `${day}/${region}/s3/aws4_request`;
    const all: Record<string, string> = { ...query, "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": `${key}/${scope}`, "X-Amz-Date": time, "X-Amz-Expires": String(expires), "X-Amz-SignedHeaders": "host" };
    const qs = Object.keys(all).sort().map((k) => `${enc(k)}=${enc(all[k])}`).join("&");
    const uri = path.split("/").map(enc).join("/");
    const request = [method, uri, qs, `host:${host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
    const toSign = ["AWS4-HMAC-SHA256", time, scope, crypto.createHash("sha256").update(request).digest("hex")].join("\n");
    const signingKey = [day, region, "s3", "aws4_request"].reduce<string | Buffer>(hmac, "AWS4" + secret);
    return `https://${host}${uri}?${qs}&X-Amz-Signature=${hmac(signingKey, toSign).toString("hex")}`;
}
