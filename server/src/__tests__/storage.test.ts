import { describe, expect, it } from "@jest/globals";
import { presign } from "../shared/utils/s3.util.js";
import { mapStrings, reason } from "../shared/utils/storage.util.js";

describe("storage", () => {
    // the worked example from AWS's "Authenticating Requests: Using Query Parameters" docs
    it("presigns like AWS SigV4 says", () => {
        const url = presign({
            method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", region: "us-east-1",
            key: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
            date: new Date("2013-05-24T00:00:00Z"), expires: 86400,
        });
        expect(url).toContain("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
    });

    it("gives every blocked download the same readable reason", () => {
        const a = reason('api.cloudinary.com answered 400: Error in loading https://ik.imagekit.io/x/a.png - 429 Too Many Requests');
        expect(a).toBe(reason("ik.imagekit.io answered 429: Too Many Requests"));
        expect(a).not.toContain("https://");
    });

    it("rewrites URLs nested in a page design and leaves the rest alone", () => {
        const at = new Date();
        const out = mapStrings({ img: "a", els: [{ src: "a", x: 1 }, { src: "b" }], at }, (s) => (s === "a" ? "new" : s));
        expect(out).toEqual({ img: "new", els: [{ src: "new", x: 1 }, { src: "b" }], at });
    });
});
