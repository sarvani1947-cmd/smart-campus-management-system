"use strict";

/**
 * Independent timetable validator for the Level-2 university CSP model.
 * Accepts verifyTimetable(data, timetable) or
 * verifyTimetable(data, resultWithTimetable).
 *
 * All 13 agreed hard constraints are verified. The eight soft constraints
 * are reported as metrics; they do not cause validation failure.
 * This file intentionally DOES NOT call canAssign() from constraints.js.
 */

const { createSessions } = require("./solver");

function arr(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}
function id(value) { return String(value); }
function types(value) {
  const raw = id(value).toUpperCase().replace(/[\s-]+/g, "_");
  if (/LECTURE|THEORY|CLASSROOM/.test(raw)) return "LECTURE";
  if (/COMPUTER|COMP_LAB|CS_LAB/.test(raw)) return "COMPUTER_LAB";
  if (/ENGINEERING|ENGG|HARDWARE/.test(raw)) return "ENGINEERING_LAB";
  return raw;
}
function roomMatches(roomType, required) {
  return required.length === 0 || required.some(t =>
    t === roomType || (t === "LAB" && (roomType === "LAB" || roomType.endsWith("_LAB")))
  );
}
function equalIdSets(a, b) {
  const x = arr(a).map(id).sort(), y = arr(b).map(id).sort();
  return x.length === y.length && x.every((value, i) => value === y[i]);
}
function stdDev(values) {
  if (!values.length) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}
function frequency(object, key, delta = 1) {
  object[key] = (object[key] ?? 0) + delta;
}

function verifyTimetable(data, timetableOrResult) {
  const errors = [];
  const errorDetails = [];
  const addError = (code, message, sessionId) => {
    errors.push(message);
    errorDetails.push({ code, message, ...(sessionId ? { sessionId } : {}) });
  };
  const fail = () => ({
    valid: false, isValid: false, verifiedSessions: 0,
    errors, errorDetails, stats: null,
  });
  let expected;
  try {
    expected = createSessions(data);
  } catch (error) {
    addError("INVALID_INPUT", error.message);
    return fail();
  }
  const timetable = Array.isArray(timetableOrResult)
    ? timetableOrResult : timetableOrResult?.timetable;
  if (!Array.isArray(timetable)) {
    addError("INVALID_OUTPUT", "Timetable must be an array (or a result with .timetable)");
    return fail();
  }
  const days = data.days;
  const periodsPerDay = data.periodsPerDay;
  if (!Array.isArray(days) || !days.length || !Number.isInteger(periodsPerDay) || periodsPerDay < 1) {
    addError("INVALID_INPUT", "Invalid days or periodsPerDay in academic input");
    return fail();
  }
  const breaks = new Set(arr(data.breakPeriods ?? data.breakPeriod));
  const daySet = new Set(days.map(id));
  const groups = new Map(arr(data.groups).map(g => [id(g.id), g]));
  const faculty = new Map(arr(data.faculty).map(f => [id(f.id), f]));
  const rooms = new Map(arr(data.rooms).map(r => [id(r.id), r]));
  const required = new Map(expected.map(s => [s.id, s]));
  const seen = new Set();
  const roomOccupancy = new Map();
  const groupOccupancy = new Map();
  const facultyOccupancy = new Map();
  const facultyDayPeriods = new Map();
  const groupDayPeriods = new Map();
  const groupDaySessions = new Map();
  const facultyDaySessions = new Map();
  const subjectDaySessions = new Map();
  const dayDistribution = Object.fromEntries(days.map(d => [d, 0]));
  const teachingPeriodsByDay = Object.fromEntries(days.map(d => [d, 0]));
  const labsByDay = Object.fromEntries(days.map(d => [d, 0]));
  const facultyPreferencesMissed = [];
  let verifiedSessions = 0;

  // H12: Every expected weekly session appears exactly once, with its original
  // group/faculty/duration/course metadata unmodified.
  if (timetable.length !== expected.length) {
    addError("SESSION_COUNT", `Expected ${expected.length} sessions, found ${timetable.length}`);
  }
  for (let index = 0; index < timetable.length; index++) {
    const row = timetable[index];
    if (!row || row.id === undefined || row.id === null) {
      addError("INVALID_SESSION", `Session at index ${index} has no id`);
      continue;
    }
    const sessionId = id(row.id);
    const base = required.get(sessionId);
    if (!base) {
      addError("UNKNOWN_SESSION", `Unexpected session ${sessionId}`, sessionId);
      continue;
    }
    if (seen.has(sessionId)) {
      addError("DUPLICATE_SESSION", `Session ${sessionId} appears more than once`, sessionId);
      continue;
    }
    seen.add(sessionId);
    const duration = row.duration;
    if (duration !== base.duration || !Number.isInteger(duration) || duration < 1) {
      addError("DURATION", `${sessionId}: expected duration ${base.duration}, got ${duration}`, sessionId);
      continue;
    }
    if (row.courseId !== undefined && id(row.courseId) !== base.courseId) {
      addError("COURSE_MISMATCH", `${sessionId}: courseId differs from offering`, sessionId);
    }
    if (row.offeringId !== undefined && id(row.offeringId) !== base.offeringId) {
      addError("OFFERING_MISMATCH", `${sessionId}: offeringId differs from expected`, sessionId);
    }
    if (!equalIdSets(row.groupIds, base.groupIds)) {
      addError("GROUP_MISMATCH", `${sessionId}: assigned groupIds do not match offering`, sessionId);
    }
    if (!equalIdSets(row.facultyIds, base.facultyIds)) {
      addError("FACULTY_MISMATCH", `${sessionId}: assigned facultyIds do not match offering`, sessionId);
    }
    if (!daySet.has(id(row.day))) {
      addError("INVALID_DAY", `${sessionId}: invalid working day '${row.day}'`, sessionId);
      continue;
    }
    if (!Number.isInteger(row.period) || row.period < 0 || row.period + duration > periodsPerDay) {
      addError("INVALID_PERIOD", `${sessionId}: invalid period ${row.period} / duration ${duration}`, sessionId);
      continue;
    }
    const rid = id(row.roomId);
    const room = rooms.get(rid);
    if (!room) {
      addError("INVALID_ROOM", `${sessionId}: unknown room '${row.roomId}'`, sessionId);
      continue;
    }
    if (!roomMatches(types(room.type ?? room.roomType), base.roomTypes)) {
      addError("ROOM_TYPE", `${sessionId}: room ${rid} is incompatible with requested roomTypes`, sessionId);
    }
    const strength = base.groupIds.reduce((sum, gid) => {
      const group = groups.get(gid);
      if (!group) {
        addError("UNKNOWN_GROUP", `${sessionId}: unknown group ${gid}`, sessionId);
        return sum;
      }
      const capacity = group.strength ?? group.studentCount ?? group.size;
      if (!Number.isInteger(capacity) || capacity <= 0) {
        addError("INVALID_GROUP_SIZE", `${sessionId}: invalid group strength for ${gid}`, sessionId);
        return sum;
      }
      return sum + capacity;
    }, 0);
    if (!Number.isInteger(room.capacity) || room.capacity < strength) {
      addError("ROOM_CAPACITY", `${sessionId}: ${rid} capacity ${room.capacity} < required ${strength}`, sessionId);
    }
    const fixed = base.fixed;
    if (fixed) {
      if (fixed.day !== undefined && id(row.day) !== id(fixed.day)) {
        addError("FIXED_DAY", `${sessionId}: must be on ${fixed.day}`, sessionId);
      }
      if (fixed.period !== undefined && row.period !== fixed.period) {
        addError("FIXED_PERIOD", `${sessionId}: must start in period ${fixed.period}`, sessionId);
      }
      if (fixed.roomId !== undefined && rid !== id(fixed.roomId)) {
        addError("FIXED_ROOM", `${sessionId}: must use room ${fixed.roomId}`, sessionId);
      }
    }
    if (base.isLab && duration > 1 && row.period + duration > periodsPerDay) {
      addError("LAB_CONTINUITY", `${sessionId}: lab cannot fit consecutively`, sessionId);
    }
    for (let offset = 0; offset < duration; offset++) {
      const p = row.period + offset;
      if (breaks.has(p)) {
        addError("BREAK", `${sessionId}: overlaps break at period ${p}`, sessionId);
      }
      const key = `${row.day}|${p}`;
      const roomKey = `${rid}|${key}`;
      const previousRoom = roomOccupancy.get(roomKey);
      if (previousRoom) {
        addError("ROOM_OVERLAP", `${sessionId} conflicts with ${previousRoom} in room ${rid} (${key})`, sessionId);
      } else roomOccupancy.set(roomKey, sessionId);
      for (const gid of base.groupIds) {
        const groupKey = `${gid}|${key}`;
        const previousGroup = groupOccupancy.get(groupKey);
        if (previousGroup) {
          addError("GROUP_OVERLAP", `${sessionId} conflicts with ${previousGroup} for group ${gid} (${key})`, sessionId);
        } else groupOccupancy.set(groupKey, sessionId);
      }
      for (const fid of base.facultyIds) {
        const facultyKey = `${fid}|${key}`;
        const previousFaculty = facultyOccupancy.get(facultyKey);
        if (previousFaculty) {
          addError("FACULTY_OVERLAP", `${sessionId} conflicts with ${previousFaculty} for faculty ${fid} (${key})`, sessionId);
        } else facultyOccupancy.set(facultyKey, sessionId);
        const dayKey = `${fid}|${row.day}`;
        if (!facultyDayPeriods.has(dayKey)) facultyDayPeriods.set(dayKey, new Set());
        facultyDayPeriods.get(dayKey).add(p);
      }
      for (const gid of base.groupIds) frequency(groupDayPeriods, `${gid}|${row.day}`);
      teachingPeriodsByDay[row.day]++;
    }
    dayDistribution[row.day]++;
    if (base.isLab) labsByDay[row.day]++;
    for (const gid of base.groupIds) {
      frequency(groupDaySessions, `${gid}|${row.day}`);
      frequency(subjectDaySessions, `${gid}|${base.courseId}|${row.day}`);
    }
    for (const fid of base.facultyIds) {
      const member = faculty.get(fid);
      if (!member) {
        addError("UNKNOWN_FACULTY", `${sessionId}: unknown faculty ${fid}`, sessionId);
        continue;
      }
      frequency(facultyDaySessions, `${fid}|${row.day}`);
      const prefs = arr(member.preferredDays);
      if (prefs.length && !prefs.map(id).includes(id(row.day))) {
        facultyPreferencesMissed.push({ sessionId, facultyId: fid, day: row.day });
      }
    }
    if (base.preferredDays.length && !base.preferredDays.includes(id(row.day))) {
      facultyPreferencesMissed.push({ sessionId, offeringId: base.offeringId, day: row.day });
    }
    verifiedSessions++;
  }
  for (const [sessionId] of required) {
    if (!seen.has(sessionId)) addError("MISSING_SESSION", `Required session ${sessionId} is missing`, sessionId);
  }

  // H9/H10 (renumbered): faculty daily and consecutive period limits.
  // Period sets avoid double-counting a duplicated conflicting period; the
  // overlap itself is separately flagged as an error above.
  for (const [fid, member] of faculty) {
    const dailyMax = member.maxPeriodsPerDay ?? Infinity;
    const runMax = member.maxConsecutivePeriods ?? Infinity;
    for (const day of days) {
      const periods = facultyDayPeriods.get(`${fid}|${day}`) ?? new Set();
      if (periods.size > dailyMax) {
        addError("FACULTY_DAILY_LIMIT", `${fid} on ${day}: ${periods.size} teaching periods exceed ${dailyMax}`);
      }
      let run = 0;
      for (let p = 0; p < periodsPerDay; p++) {
        run = periods.has(p) && !breaks.has(p) ? run + 1 : 0;
        if (run > runMax) {
          addError("FACULTY_CONSECUTIVE_LIMIT", `${fid} on ${day}: exceeds ${runMax} consecutive periods`);
          break;
        }
      }
    }
  }

  const groupDayLoads = Object.fromEntries([...groups.keys()].map(gid => [
    gid, days.map(day => groupDayPeriods[`${gid}|${day}`] || 0)
  ]));
  const facultyDayLoads = Object.fromEntries([...faculty.keys()].map(fid => [
    fid, days.map(day => facultyDayPeriods.get(`${fid}|${day}`)?.size || 0)
  ]));
  const sameSubjectRepeatDays = Object.entries(subjectDaySessions)
    .filter(([, count]) => count > 1)
    .map(([key, count]) => ({ key, count }));
  const isolatedGroupDays = Object.entries(groupDaySessions)
    .filter(([, count]) => count === 1).length;
  const overloadedGroupDays = Object.entries(groupDayLoads).flatMap(([gid, loads]) => {
    const weekly = loads.reduce((a, b) => a + b, 0);
    const threshold = Math.ceil(weekly / days.length) + 1;
    return loads.flatMap((load, d) => load > threshold
      ? [{ groupId: gid, day: days[d], teachingPeriods: load, softThreshold: threshold }]
      : []);
  });
  const stats = {
    expectedSessions: expected.length,
    actualSessions: timetable.length,
    dayDistribution,
    teachingPeriodsByDay,
    labsByDay,
    groupDayLoads,
    facultyDayLoads,
    softMetrics: {
      overallDayStdDev: stdDev(Object.values(dayDistribution)),
      averageGroupDayStdDev: groups.size
        ? Object.values(groupDayLoads).reduce((sum, loads) => sum + stdDev(loads), 0) / groups.size : 0,
      averageFacultyDayStdDev: faculty.size
        ? Object.values(facultyDayLoads).reduce((sum, loads) => sum + stdDev(loads), 0) / faculty.size : 0,
      labDayStdDev: stdDev(Object.values(labsByDay)),
      sameSubjectRepeatDays,
      overloadedGroupDays,
      isolatedGroupDays,
      preferredDayMisses: facultyPreferencesMissed,
    },
  };
  return {
    valid: errors.length === 0,
    isValid: errors.length === 0,
    verifiedSessions,
    errors,
    errorDetails,
    stats,
  };
}

module.exports = { verifyTimetable };
