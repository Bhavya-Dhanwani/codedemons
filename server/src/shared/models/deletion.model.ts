// Importing modules
import mongoose from "mongoose";

// one line per delete made in the admin panel. There is deliberately no API to edit or remove these.
const deletionSchema = new mongoose.Schema({

    type: { type: String, required: true },
    name: { type: String, default: "" },
    admin: { type: String, default: "" },
    ip: { type: String, default: "" },
    device: { type: String, default: "" }, // random id kept by that browser
    userAgent: { type: String, default: "" },
    // what was removed, so it can be read back and typed in again
    copy: { type: mongoose.Schema.Types.Mixed, default: null },

}, { timestamps: true, minimize: false });

const Deletion = mongoose.model("Deletion", deletionSchema);

export default Deletion;
