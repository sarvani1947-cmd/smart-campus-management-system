
const mongoose = require("mongoose");

const sclassSchema = new mongoose.Schema({
    sclassName: {
        type: String,
        required: true,
    },
    school: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "admin"
    },

    // Connect this class to the CSP timetable
    timetableGroupId: {
        type: String,
        default: null
    }

}, { timestamps: true });

module.exports = mongoose.model("sclass", sclassSchema);
