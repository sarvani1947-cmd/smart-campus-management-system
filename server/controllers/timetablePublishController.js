
"use strict";

const mongoose = require("mongoose");
const Timetable = require("../models/timetableSchema");

async function publishTimetable(req, res) {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid timetable ID"
    });
  }

  const session = await mongoose.startSession();

  try {
    let publishedTimetable;

    await session.withTransaction(async () => {
      // Find the draft belonging to the logged-in Admin.
      const draft = await Timetable.findOne({
        _id: id,
        school: req.admin.id,
        status: "DRAFT"
      }).session(session);

      if (!draft) {
        const error = new Error(
          "Draft timetable not found or not authorized"
        );
        error.statusCode = 404;
        throw error;
      }

      // Archive the previously published timetable.
      await Timetable.updateMany(
        {
          school: req.admin.id,
          status: "PUBLISHED"
        },
        {
          $set: { status: "ARCHIVED" }
        },
        { session }
      );

      // Publish the selected draft.
      draft.status = "PUBLISHED";
      draft.publishedAt = new Date();

      await draft.save({ session });

      publishedTimetable = draft;
    });

    return res.status(200).json({
      success: true,
      message: "Timetable published successfully",
      timetableId: publishedTimetable._id,
      status: publishedTimetable.status,
      publishedAt: publishedTimetable.publishedAt,
      totalSessions: publishedTimetable.totalSessions
    });

  } catch (error) {
    if (error.statusCode === 404) {
      return res.status(404).json({
        success: false,
        message: error.message
      });
    }

    console.error("Publish timetable error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to publish timetable"
    });

  } finally {
    await session.endSession();
  }
}

module.exports = { publishTimetable };
