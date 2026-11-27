
"use strict";

const { parseCSV } = require("../utils/csv-parser");
const { validateTimetableData } = require("../utils/timetable-validator");
const { generateTimetable } = require("../timetable-solver/solver");
const { verifyTimetable } = require("../timetable-solver/verifyTimetable");
const Timetable = require("../models/timetableSchema");

const REQUIRED_FILES = ["faculty", "rooms", "groups", "courses"];

async function generateTimetableFromCSV(req, res) {
  try {
    // STEP 1: Check uploaded CSV files
    const uploaded = req.files || {};

    const missingFiles = REQUIRED_FILES.filter(
      name => !uploaded[name] || uploaded[name].length === 0
    );

    if (missingFiles.length > 0) {
      return res.status(400).json({
        success: false,
        stage: "UPLOAD",
        message: "Required CSV files are missing",
        errors: missingFiles.map(name => ({
          file: `${name}.csv`,
          row: 0,
          field: "file",
          message: "Please upload this CSV file"
        }))
      });
    }

    // STEP 2: Parse CSV files
    const input = {};

    for (const name of REQUIRED_FILES) {
      try {
        input[name] = parseCSV(uploaded[name][0]);
      } catch (error) {
        return res.status(400).json({
          success: false,
          stage: "PARSING",
          message: `Unable to parse ${name}.csv`,
          errors: [{
            file: `${name}.csv`,
            message: error.message
          }]
        });
      }
    }

    // STEP 3: Validate academic data
    const validation = validateTimetableData(input);

    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        stage: "VALIDATION",
        message: "Uploaded academic data contains errors",
        errors: validation.errors
      });
    }

    const data = validation.data;

    // STEP 4: Generate timetable using CSP
    const result = generateTimetable(data, {
      timeoutMs: 120000
    });

    if (result.status !== "SUCCESS") {
      return res.status(422).json({
        success: false,
        stage: "GENERATION",
        status: result.status,
        message: "Timetable generation was unsuccessful",
        errors: result.errors || []
      });
    }

    // STEP 5: Automatically verify timetable
    const verification = verifyTimetable(data, result);

    if (!verification.valid) {
      return res.status(422).json({
        success: false,
        stage: "VERIFICATION",
        message: "Generated timetable failed verification",
        errors: verification.errors,
        errorDetails: verification.errorDetails
      });
    }

    // STEP 6: Save verified timetable to MongoDB as DRAFT
    const draft = await Timetable.create({
      school: req.admin.id,
      sessions: result.timetable,
      totalSessions: result.totalSessions,
      status: "DRAFT"
    });

    // STEP 7: Return success response
    return res.status(200).json({
      success: true,
      message: "Timetable generated, verified, and saved as draft successfully",

      status: result.status,
      timetableId: draft._id,
      draftStatus: draft.status,
      savedToDatabase: true,

      timetable: result.timetable,
      totalSessions: result.totalSessions,
      nodesExplored: result.nodesExplored,
      backtracks: result.backtracks,
      timeMs: result.timeMs,

      verification: {
        valid: verification.valid,
        verifiedSessions: verification.verifiedSessions,
        stats: verification.stats
      }
    });

  } catch (error) {
    console.error("Timetable generation error:", error);

    return res.status(500).json({
      success: false,
      stage: "SERVER",
      message: "An unexpected error occurred during timetable generation"
    });
  }
}

module.exports = { generateTimetableFromCSV };
