
const {
  generateTimetable
} = require("../timetable-solver/solver");

const {
  verifyTimetable
} = require("../timetable-solver/verifyTimetable");

const largeUniversityData = require(
  "../timetable-solver/largeUniversityData"
);

const generateUniversityTimetable = async (req, res) => {
  try {
    console.log("Timetable generation requested");

const Timetable = require("../models/timetableSchema");

    // Temporary: use the verified test dataset.
    // Later, replace this with validated Admin input.
    const data = largeUniversityData;

    const result = generateTimetable(data, {
      timeoutMs: 120000
    });

    if (result.status !== "SUCCESS") {
      return res.status(422).json({
        success: false,
        status: result.status,
        message: "Timetable generation was unsuccessful"
      });
    }

    const verification = verifyTimetable(
      data,
      result.timetable
    );

    if (!verification.valid) {
      return res.status(422).json({
        success: false,
        message: "Generated timetable failed verification",
        errors: verification.errors
      });
    }

   
        // Save only the successfully verified timetable.
        const draft = await Timetable.create({
            school: req.admin.id,
            sessions: result.timetable,
            totalSessions: result.totalSessions,
            status: "DRAFT"
        });


    return res.status(200).json({
      success: true,
      message: "Timetable generated successfully",
      totalSessions: result.timetable.length,
      dayDistribution: result.dayDistribution,
      timetableId: draft._id,
      draftStatus: draft.status,
      savedToDatabase: true,
      timetable: result.timetable
    });

  } catch (error) {
    console.error("Timetable generation error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

module.exports = {
  generateUniversityTimetable
};
