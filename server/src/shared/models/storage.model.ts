// Importing modules
import mongoose from "mongoose";

export const PROVIDERS = ["imagekit", "cloudinary", "r2"] as const;

// a media storage account added from the admin panel
const storageSchema = new mongoose.Schema({

    name: { type: String, required: true, trim: true },
    provider: { type: String, enum: PROVIDERS, required: true },
    // credentials, shaped per provider (see storage.util.ts). Never sent back to the browser.
    config: { type: mongoose.Schema.Types.Mixed, required: true },
    limitGB: { type: Number, default: 20 }, // monthly bandwidth cap
    active: { type: Boolean, default: false }, // new uploads go here

    percent: { type: Number, default: 0 },
    checkedAt: { type: Date, default: null },
    error: { type: String, default: "" },

}, { timestamps: true });

const Storage = mongoose.model("Storage", storageSchema);

export default Storage;
