
"use strict";

const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema({
  id: { type: String, required: true },
  offeringId: { type: String, required: true },
  courseId: { type: String, required: true },

  groupIds: {
    type: [String],
    required: true
  },

  facultyIds: {
    type: [String],
    required: true
  },

  duration: {
    type: Number,
    required: true,
    min: 1
  },

  roomTypes: {
    type: [String],
    default: []
  },

  isLab: {
    type: Boolean,
    default: false
  },

  day: {
    type: String,
    required: true,
    enum: [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday"
    ]
  },

  period: {
    type: Number,
    required: true,
    min: 0
  },

  roomId: {
    type: String,
    required: true
  }
}, { _id: false });

const timetableSchema = new mongoose.Schema({
  school: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "admin",
    required: true,
    index: true
  },

  sessions: {
    type: [sessionSchema],
    default: []
  },

  status: {
  type: String,
  enum: ["DRAFT", "PUBLISHED", "ARCHIVED"],
  default: "DRAFT"
},

  totalSessions: {
    type: Number,
    required: true,
    min: 0
  },

  generatedAt: {
    type: Date,
    default: Date.now
  },

  publishedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

module.exports = mongoose.model("timetable", timetableSchema);
