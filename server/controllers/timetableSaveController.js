
"use strict";

const Timetable = require("../models/timetableSchema");
const { validateTimetableData } = require("../utils/timetable-validator");
const { verifyTimetable } = require("../timetable-solver/verifyTimetable");

const saveTimetableDraft = async (req, res) => {
    try {
        const { timetable, academicData } = req.body;

        if (!Array.isArray(timetable) || !academicData) {
            return res.status(400).json({
                success: false,
                message: "Timetable and academic data are required"
            });
        }

        // Revalidate the academic data on the server.
        const validation = validateTimetableData(academicData);

        if (!validation.valid) {
            return res.status(400).json({
                success: false,
                message: "Invalid academic data",
                errors: validation.errors
            });
        }

        // Never trust a timetable submitted by the frontend.
        const verification = verifyTimetable(
            validation.data,
            timetable
        );

        if (!verification.valid) {
            return res.status(422).json({
                success: false,
                message: "Timetable verification failed",
                errors: verification.errors
            });
        }

        const draft = await Timetable.create({
            school: req.admin.id,
            sessions: timetable,
            totalSessions: timetable.length,
            status: "DRAFT"
        });

        return res.status(201).json({
            success: true,
            message: "Timetable saved as draft",
            timetableId: draft._id,
            status: draft.status,
            totalSessions: draft.totalSessions
        });

    } catch (error) {
        console.error("Save timetable error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save timetable"
        });
    }
};

module.exports = { saveTimetableDraft };
