
"use strict";

const REQUIRED = {
  faculty: ["id", "maxPeriodsPerDay", "maxConsecutivePeriods"],
  rooms: ["id", "type", "capacity"],
  groups: ["id", "department", "semester", "section", "strength"],
  courses: [
    "id", "courseId", "groupIds", "facultyIds",
    "weeklySessions", "duration", "roomTypes"
  ]
};

const ROOM_TYPES = new Set([
  "LECTURE", "COMPUTER_LAB", "ENGINEERING_LAB", "LAB"
]);

function validateTimetableData(input) {
  const errors = [];
  const data = {};

  function error(file, row, field, message) {
    errors.push({ file: `${file}.csv`, row, field, message });
  }

  function positiveInt(value, file, row, field) {
    const text = String(value ?? "").trim();
    const number = Number(text);

    if (!/^\d+$/.test(text) ||
        !Number.isSafeInteger(number) || number <= 0) {
      error(file, row, field, "Must be a positive integer");
      return null;
    }
    return number;
  }

  function idList(value) {
    // Use | or ; between multiple IDs in one CSV cell.
    return String(value ?? "")
      .split(/[|;]/)
      .map(x => x.trim())
      .filter(Boolean);
  }

  function checkRows(file) {
    const rows = input?.[file];

    if (!Array.isArray(rows) || rows.length === 0) {
      error(file, 0, "file", "File is missing or has no data rows");
      return [];
    }

    const headers = Object.keys(rows[0]);

    for (const field of REQUIRED[file]) {
      if (!headers.includes(field)) {
        error(file, 1, field, "Required column is missing");
      }
    }

    const seen = new Set();

    rows.forEach((row, index) => {
      const rowNumber = index + 2;

      for (const field of REQUIRED[file]) {
        if (String(row[field] ?? "").trim() === "") {
          error(file, rowNumber, field, "Required value is missing");
        }
      }

      const id = String(row.id ?? "").trim();

      if (id) {
        if (seen.has(id)) {
          error(file, rowNumber, "id", `Duplicate ID: ${id}`);
        }
        seen.add(id);
      }
    });

    return rows;
  }

  for (const file of Object.keys(REQUIRED)) {
    data[file] = checkRows(file);
  }

  const faculty = data.faculty.map((row, i) => ({
    id: String(row.id ?? "").trim(),
    maxPeriodsPerDay: positiveInt(
      row.maxPeriodsPerDay, "faculty", i + 2, "maxPeriodsPerDay"
    ),
    maxConsecutivePeriods: positiveInt(
      row.maxConsecutivePeriods, "faculty", i + 2,
      "maxConsecutivePeriods"
    )
  }));

  const rooms = data.rooms.map((row, i) => {
    const type = String(row.type ?? "").trim().toUpperCase();

    if (type && !ROOM_TYPES.has(type)) {
      error("rooms", i + 2, "type", `Unsupported room type: ${type}`);
    }

    return {
      id: String(row.id ?? "").trim(),
      type,
      capacity: positiveInt(row.capacity, "rooms", i + 2, "capacity")
    };
  });

  const groups = data.groups.map((row, i) => ({
    id: String(row.id ?? "").trim(),
    department: String(row.department ?? "").trim(),
    semester: positiveInt(row.semester, "groups", i + 2, "semester"),
    section: String(row.section ?? "").trim(),
    strength: positiveInt(row.strength, "groups", i + 2, "strength")
  }));

  const facultyIds = new Set(faculty.map(x => x.id).filter(Boolean));
  const groupIds = new Set(groups.map(x => x.id).filter(Boolean));
  const roomTypes = new Set(rooms.map(x => x.type).filter(Boolean));

  const courseOfferings = data.courses.map((row, i) => {
    const rowNumber = i + 2;
    const assignedGroups = idList(row.groupIds);
    const assignedFaculty = idList(row.facultyIds);
    const requiredRooms = idList(row.roomTypes)
      .map(x => x.toUpperCase());

    for (const id of assignedGroups) {
      if (!groupIds.has(id)) {
        error("courses", rowNumber, "groupIds", `Unknown group: ${id}`);
      }
    }

    for (const id of assignedFaculty) {
      if (!facultyIds.has(id)) {
        error("courses", rowNumber, "facultyIds", `Unknown faculty: ${id}`);
      }
    }

    for (const type of requiredRooms) {
      if (!ROOM_TYPES.has(type)) {
        error("courses", rowNumber, "roomTypes",
          `Unsupported room type: ${type}`);
      }
    }

    if (requiredRooms.length > 0 &&
        !requiredRooms.some(type =>
          roomTypes.has(type) ||
          (type === "LAB" &&
            [...roomTypes].some(t => t.endsWith("_LAB")))
        )) {
      error("courses", rowNumber, "roomTypes",
        "No compatible room type is available");
    }

    const labText = String(row.isLab ?? "").trim().toLowerCase();

    if (labText && !["true", "false"].includes(labText)) {
      error("courses", rowNumber, "isLab",
        "Must be true or false");
    }

    const duration = positiveInt(
      row.duration, "courses", rowNumber, "duration"
    );

    if (duration !== null && duration > 6) {
      error("courses", rowNumber, "duration",
        "Duration cannot exceed 6 teaching periods per day");
    }

    return {
      id: String(row.id ?? "").trim(),
      courseId: String(row.courseId ?? "").trim(),
      groupIds: assignedGroups,
      facultyIds: assignedFaculty,
      weeklySessions: positiveInt(
        row.weeklySessions, "courses", rowNumber, "weeklySessions"
      ),
      duration,
      roomTypes: requiredRooms,
      isLab: labText === "true"
    };
  });

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? {
      days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      periodsPerDay: 7,
      breakPeriod: 3,
      faculty,
      rooms,
      groups,
      courseOfferings
    } : null
  };
}

module.exports = { validateTimetableData };
