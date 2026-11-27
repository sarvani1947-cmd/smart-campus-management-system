
"use strict";

require("dotenv").config();

const mongoose = require("mongoose");
const Timetable = require("./models/timetableSchema");

async function checkTimetables() {
  try {
    await mongoose.connect(process.env.MONGO_URL);

    const ids = [
      "6af8906ee3474e360bced226",
      "6af9311362fe75d2818f0460"
    ];

    const timetables = await Timetable.find({
      _id: { $in: ids }
    });

    for (const id of ids) {
      const timetable = timetables.find(
        t => t._id.toString() === id
      );

      if (!timetable) {
        console.log("Timetable not found:", id);
        continue;
      }

      console.log("--------------------------");
      console.log("ID:", timetable._id.toString());
      console.log("Status:", timetable.status);
      console.log("Total Sessions:", timetable.totalSessions);
    }

  } catch (error) {
    console.error("Error:", error.message);
  } finally {
    await mongoose.disconnect();
  }
}

checkTimetables();
