
"use strict";

const Timetable = require("../models/timetableSchema");

// Admin: View currently published university timetable
async function getAdminTimetable(req, res) {
    try {
        const timetable = await Timetable.findOne({
            school: req.admin.id,
            status: "PUBLISHED"
        }).lean();

        if (!timetable) {
            return res.status(404).json({
                success: false,
                message: "No published timetable found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Published timetable retrieved successfully",
            timetableId: timetable._id,
            status: timetable.status,
            totalSessions: timetable.totalSessions,
            publishedAt: timetable.publishedAt,
            timetable: timetable.sessions
        });

    } catch (error) {
        console.error("Admin timetable viewing error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve published timetable"
        });
    }
}

module.exports = {
    getAdminTimetable
};
