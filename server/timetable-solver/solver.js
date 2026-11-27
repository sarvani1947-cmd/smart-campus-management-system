"use strict";

/**
 * Level-2 university timetabling CSP solver (Node.js >= 18; no dependencies).
 *
 * Hard constraints: five-day/period bounds, breaks, no faculty/group/room
 * overlap, room capacity/type, faculty daily/consecutive limits, contiguous
 * multi-period labs, exact weekly session counts, fixed assignments.
 *
 * Deliberately NOT checked: equipment, faculty/group unavailable slots,
 * faculty-course eligibility, room unavailability, student/faculty gaps.
 *
 * Search: backtracking + dynamic MRV + degree tie-break + approximate LCV
 * (remaining-domain pressure) + reversible forward checking. Soft constraints
 * are placement-order preferences; global optimality is not guaranteed.
 */

const DEFAULT_TIMEOUT_MS = 120_000;
const DAY_WEIGHTS = Object.freeze({
  globalBalance: 2.5,   // S1: spread all sessions across the week
  groupBalance: 28,    // S2: spread teaching periods for each group
  periodBalance: 15,
  sameCourseDay: 95,   // S3: separate repetitions of a course
  preferredDays: 35,   // S4: prefer configured faculty/offering days
  groupOverload: 140,  // S5: avoid excessive teaching periods per day
  labBalance: 8,      // S6: spread labs across the week
  facultyBalance: 7,  // S7: spread each instructor's teaching workload
  isolatedClass: 2,   // S8: weak preference against isolated class-days
  lcv: 8,             // least-constraining-value pressure (not a hard rule)
});

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}
function keyOf(value) { return String(value); }
function arrayOf(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}
function idsOf(value) {
  return [...new Set(arrayOf(value).map(x => (x && typeof x === "object" ? x.id : x)).map(keyOf))];
}
function normalizedType(value) {
  const raw = String(value).toUpperCase().replace(/[\s-]+/g, "_");
  if (/LECTURE|THEORY|CLASSROOM/.test(raw)) return "LECTURE";
  if (/COMPUTER|COMP_LAB|CS_LAB/.test(raw)) return "COMPUTER_LAB";
  if (/ENGINEERING|ENGG|HARDWARE/.test(raw)) return "ENGINEERING_LAB";
  return raw;
}
function roomMatches(roomType, requiredTypes) {
  if (requiredTypes.length === 0) return true;
  return requiredTypes.some(t =>
    t === roomType || (t === "LAB" && (roomType === "LAB" || roomType.endsWith("_LAB")))
  );
}
function asPositiveInteger(value, name) {
  invariant(Number.isInteger(value) && value > 0, `${name} must be a positive integer`);
  return value;
}
function uniqueIdMap(items, name) {
  invariant(Array.isArray(items), `${name} must be an array`);
  const map = new Map();
  for (const item of items) {
    invariant(item && item.id !== undefined && item.id !== null, `${name} contains an entry without an id`);
    const id = keyOf(item.id);
    invariant(!map.has(id), `Duplicate ${name} id: ${id}`);
    map.set(id, item);
  }
  return map;
}

/** Create exactly one session per requested weekly meeting. */
function createSessions(data) {
  invariant(data && typeof data === "object", "Data object is required");
  const offerings = data.courseOfferings ?? data.offerings;
  invariant(Array.isArray(offerings), "Expected data.courseOfferings (or data.offerings) array");
  const seenOfferings = new Set();
  const sessions = [];

  for (const offering of offerings) {
    invariant(offering && offering.id !== undefined, "Each course offering must have an id");
    const offeringId = keyOf(offering.id);
    invariant(!seenOfferings.has(offeringId), `Duplicate offering id: ${offeringId}`);
    seenOfferings.add(offeringId);
    const count = asPositiveInteger(
      offering.weeklySessions ?? offering.sessionsPerWeek,
      `${offeringId}.weeklySessions`
    );
    const duration = asPositiveInteger(offering.duration ?? 1, `${offeringId}.duration`);
    const groupIds = idsOf(offering.groupIds ?? offering.groupId);
    const facultyIds = idsOf(offering.facultyIds ?? offering.facultyId);
    invariant(groupIds.length > 0, `${offeringId} needs at least one group`);
    invariant(facultyIds.length > 0, `${offeringId} needs at least one faculty member`);
    const roomTypes = arrayOf(offering.roomTypes ?? offering.roomType)
      .map(normalizedType);
    const courseId = keyOf(offering.courseId ?? offering.courseCode ?? offering.id);

    for (let i = 0; i < count; i++) {
      // An array fixes individual occurrences. A single fixed object with
      // multiple weekly meetings fixes only the FIRST occurrence.
      const fixed = Array.isArray(offering.fixed)
        ? (offering.fixed[i] ?? null)
        : (i === 0 ? (offering.fixed ?? null) : null);
      sessions.push({
        id: `${offeringId}_${i + 1}`,
        offeringId,
        courseId,
        groupIds: groupIds.slice(),
        facultyIds: facultyIds.slice(),
        weeklyOccurrence: i + 1,
        duration,
        roomTypes: roomTypes.slice(),
        isLab: offering.isLab === true || duration > 1 || roomTypes.some(t => t.includes("LAB")),
        preferredDays: arrayOf(offering.preferredDays).map(keyOf),
        fixed: fixed ? { ...fixed } : null,
      });
    }
  }
  return sessions;
}

function buildModel(data) {
  invariant(Array.isArray(data.days) && data.days.length > 0, "data.days must be nonempty");
  const days = data.days.map(keyOf);
  invariant(new Set(days).size === days.length, "Working days must be unique");
  const periodsPerDay = asPositiveInteger(data.periodsPerDay, "periodsPerDay");
  invariant(periodsPerDay <= 32, "periodsPerDay must be <= 32");
  const breakPeriods = new Set(arrayOf(data.breakPeriods ?? data.breakPeriod));
  for (const b of breakPeriods) {
    invariant(Number.isInteger(b) && b >= 0 && b < periodsPerDay, `Invalid break period: ${b}`);
  }
  const groupItems = data.groups;
  const facultyItems = data.faculty;
  const roomItems = data.rooms;
  const groupMap = uniqueIdMap(groupItems, "groups");
  const facultyMap = uniqueIdMap(facultyItems, "faculty");
  const roomMap = uniqueIdMap(roomItems, "rooms");
  invariant(roomItems.length > 0, "At least one room is required");

  const groups = [...groupMap.values()].map((g, index) => ({
    id: keyOf(g.id), index,
    strength: asPositiveInteger(g.strength ?? g.studentCount ?? g.size, `group ${g.id} strength`),
  }));
  const faculty = [...facultyMap.values()].map((f, index) => ({
    id: keyOf(f.id), index,
    maxDay: f.maxPeriodsPerDay === undefined ? Infinity : asPositiveInteger(f.maxPeriodsPerDay, `${f.id}.maxPeriodsPerDay`),
    maxConsecutive: f.maxConsecutivePeriods === undefined ? Infinity : asPositiveInteger(f.maxConsecutivePeriods, `${f.id}.maxConsecutivePeriods`),
    preferredDays: new Set(arrayOf(f.preferredDays).map(keyOf)),
  }));
  const rooms = [...roomMap.values()].map((r, index) => ({
    id: keyOf(r.id), index, type: normalizedType(r.type ?? r.roomType),
    capacity: asPositiveInteger(r.capacity, `${r.id}.capacity`),
  }));
  const groupById = new Map(groups.map(g => [g.id, g]));
  const facultyById = new Map(faculty.map(f => [f.id, f]));
  const roomById = new Map(rooms.map(r => [r.id, r]));
  const dayByName = new Map(days.map((day, i) => [day, i]));
  const sessions = createSessions(data);
  const totalSlots = days.length * periodsPerDay;
  const groupWeekPeriods = new Uint16Array(groups.length);
  const facultyWeekPeriods = new Uint16Array(faculty.length);

  const internalSessions = sessions.map((s, index) => {
    const groupIndices = s.groupIds.map(id => {
      invariant(groupById.has(id), `${s.id}: unknown group ${id}`);
      return groupById.get(id).index;
    });
    const facultyIndices = s.facultyIds.map(id => {
      invariant(facultyById.has(id), `${s.id}: unknown faculty ${id}`);
      return facultyById.get(id).index;
    });
    const neededCapacity = groupIndices.reduce((sum, g) => sum + groups[g].strength, 0);
    const eligibleRoomIndices = rooms.filter(r =>
      r.capacity >= neededCapacity && roomMatches(r.type, s.roomTypes)
    ).map(r => r.index);
    const roomSet = new Set(eligibleRoomIndices);
    for (const g of groupIndices) groupWeekPeriods[g] += s.duration;
    for (const f of facultyIndices) facultyWeekPeriods[f] += s.duration;

    const fixed = s.fixed;
    if (fixed && fixed.day !== undefined) {
      invariant(dayByName.has(keyOf(fixed.day)), `${s.id}: invalid fixed day ${fixed.day}`);
    }
    if (fixed && fixed.period !== undefined) {
      invariant(Number.isInteger(fixed.period), `${s.id}: fixed period must be an integer`);
    }
    if (fixed && fixed.roomId !== undefined) {
      invariant(roomById.has(keyOf(fixed.roomId)), `${s.id}: unknown fixed room ${fixed.roomId}`);
    }
    const choices = [];
    for (let d = 0; d < days.length; d++) {
      if (fixed?.day !== undefined && days[d] !== keyOf(fixed.day)) continue;
      for (let p = 0; p + s.duration <= periodsPerDay; p++) {
        if (fixed?.period !== undefined && p !== fixed.period) continue;
        let containsBreak = false;
        for (let k = 0; k < s.duration; k++) {
          if (breakPeriods.has(p + k)) { containsBreak = true; break; }
        }
        if (containsBreak) continue;
        for (const r of eligibleRoomIndices) {
          if (fixed?.roomId !== undefined && rooms[r].id !== keyOf(fixed.roomId)) continue;
          choices.push({
            dayIndex: d, period: p, roomIndex: r,
            mask: (((2 ** s.duration) - 1) * (2 ** p)) >>> 0,
          });
        }
      }
    }
    invariant(choices.length > 0, `${s.id}: no feasible domain (room type/capacity/break/fixed placement)`);
    return {
      ...s, index, groupIndices, facultyIndices, roomSet,
      choices, neededCapacity,
      fixedDayIndex: fixed?.day === undefined ? -1 : dayByName.get(keyOf(fixed.day)),
    };
  });

  // Static degree is used as the MRV tie-breaker. Include shared room choices,
  // but weight shared group/faculty more heavily than a generic room overlap.
  const degree = new Int32Array(sessions.length);
  const sharesDirect = Array.from({ length: sessions.length }, () => new Uint8Array(sessions.length));
  for (let i = 0; i < internalSessions.length; i++) {
    for (let j = i + 1; j < internalSessions.length; j++) {
      const a = internalSessions[i], b = internalSessions[j];
      const direct = a.groupIndices.some(g => b.groupIndices.includes(g)) ||
        a.facultyIndices.some(f => b.facultyIndices.includes(f));
      if (direct) { sharesDirect[i][j] = 1; sharesDirect[j][i] = 1; }
      const sameRoomPool = a.roomSet.size < b.roomSet.size
        ? [...a.roomSet].some(r => b.roomSet.has(r))
        : [...b.roomSet].some(r => a.roomSet.has(r));
      if (direct || sameRoomPool) {
        degree[i] += direct ? 10 : 1;
        degree[j] += direct ? 10 : 1;
      }
    }
  }
  return {
    days, periodsPerDay, breakPeriods, groups, faculty, rooms,
    sessions: internalSessions, publicSessions: sessions, totalSlots,
    groupWeekPeriods, facultyWeekPeriods, degree, sharesDirect,
  };
}

function generateTimetable(data, options = {}) {
  const start = Date.now();
  const opts = typeof options === "number" ? { timeoutMs: options } : options;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxNodes = opts.maxNodes ?? Infinity;
  const weights = { ...DAY_WEIGHTS, ...(opts.weights ?? {}) };
  let model;
  try {
    invariant(Number.isFinite(timeoutMs) && timeoutMs > 0, "timeoutMs must be > 0");
    invariant(maxNodes === Infinity || (Number.isInteger(maxNodes) && maxNodes > 0), "maxNodes must be positive");
    model = buildModel(data);
  } catch (error) {
    return { status: "INVALID_INPUT", timetable: [], errors: [error.message],
      nodesExplored: 0, backtracks: 0, timeMs: Date.now() - start };
  }
  const { days, periodsPerDay: P, groups, faculty, rooms, sessions,
    totalSlots: T, degree, sharesDirect, groupWeekPeriods } = model;
  const n = sessions.length;
  const D = days.length;
  const occupiedRoom = new Uint8Array(rooms.length * T);
  const occupiedGroup = new Uint8Array(groups.length * T);
  const occupiedFaculty = new Uint8Array(faculty.length * T);
  const groupDayLoad = new Uint16Array(groups.length * D);
  const groupPeriodLoad = new Uint16Array(groups.length * P);
  const facultyDayLoad = new Uint16Array(faculty.length * D);
  const facultyMasks = new Uint32Array(faculty.length * D);
  const daySessionLoad = new Uint16Array(D);
  const labDayLoad = new Uint16Array(D);
  const groupDayCount = new Uint16Array(groups.length * D);
  const subjectDayCount = new Map();
  const assigned = new Uint8Array(n);
  const assignments = new Array(n);
  const domains = sessions.map(s => s.choices.map((_, i) => i));
  let nodesExplored = 0;
  let backtracks = 0;
  let stop = null;
  const deadline = start + timeoutMs;

  function subjectKey(session, g, d) { return `${g}|${session.courseId}|${d}`; }

  function consecutiveAllowed(f, d, mask) {
    const max = faculty[f].maxConsecutive;
    if (max >= P) return true;
    const bits = (facultyMasks[f * D + d] | mask) >>> 0;
    let run = 0;
    for (let p = 0; p < P; p++) {
      if ((bits & (1 << p)) !== 0) {
        if (++run > max) return false;
      } else run = 0;
    }
    return true;
  }

  function isFeasible(s, c) {
    const d = c.dayIndex, p = c.period, r = c.roomIndex;
    for (let k = 0; k < s.duration; k++) {
      const time = d * P + p + k;
      if (occupiedRoom[r * T + time]) return false;
      for (const g of s.groupIndices) if (occupiedGroup[g * T + time]) return false;
      for (const f of s.facultyIndices) if (occupiedFaculty[f * T + time]) return false;
    }
    for (const f of s.facultyIndices) {
      if (facultyDayLoad[f * D + d] + s.duration > faculty[f].maxDay) return false;
      if (!consecutiveAllowed(f, d, c.mask)) return false;
    }
    return true;
  }

  function apply(s, c, direction) {
    const d = c.dayIndex, p = c.period, r = c.roomIndex;
    for (let k = 0; k < s.duration; k++) {
      const time = d * P + p + k;
      occupiedRoom[r * T + time] = direction > 0 ? 1 : 0;
      for (const g of s.groupIndices) occupiedGroup[g * T + time] = direction > 0 ? 1 : 0;
      for (const f of s.facultyIndices) occupiedFaculty[f * T + time] = direction > 0 ? 1 : 0;
    }
    for (const g of s.groupIndices) {
      groupDayLoad[g * D + d] += direction * s.duration;
      groupDayCount[g * D + d] += direction;

      // Track the periods used by this group across the week
      for (let k = 0; k < s.duration; k++) {
        const periodIndex = c.period + k;
        groupPeriodLoad[g * P + periodIndex] += direction;
      }
      const key = subjectKey(s, g, d);
      const current = (subjectDayCount.get(key) || 0) + direction;
      if (current) subjectDayCount.set(key, current);
      else subjectDayCount.delete(key);
    }
    for (const f of s.facultyIndices) {
      facultyDayLoad[f * D + d] += direction * s.duration;
      const offset = f * D + d;
      if (direction > 0) facultyMasks[offset] = (facultyMasks[offset] | c.mask) >>> 0;
      else facultyMasks[offset] = (facultyMasks[offset] & ~c.mask) >>> 0;
    }
    daySessionLoad[d] += direction;
    if (s.isLab) labDayLoad[d] += direction;
  }

  function chooseVariable() {
    let best = -1, min = Infinity, bestDegree = -Infinity;
    for (let i = 0; i < n; i++) {
      if (assigned[i]) continue;
      const size = domains[i].length;
      if (size === 0) return -2;
      if (size < min || (size === min && degree[i] > bestDegree)) {
        best = i; min = size; bestDegree = degree[i];
      }
    }
    return best;
  }

  // LCV approximation: remaining-domain pressure for each room/faculty/group
  // at each time slot. Smaller pressure means the placement consumes a less
  // contested resource, leaving greater expected flexibility for other sessions.
  function buildLCVPressure(chosen) {
    const roomPressure = new Float32Array(rooms.length * T);
    const groupPressure = new Float32Array(groups.length * T);
    const facultyPressure = new Float32Array(faculty.length * T);
    for (let i = 0; i < n; i++) {
      if (i === chosen || assigned[i]) continue;
      const s = sessions[i];
      const remaining = domains[i];
      const w = 1 / remaining.length;
      for (let q = 0; q < remaining.length; q++) {
        const c = s.choices[remaining[q]];
        const base = c.dayIndex * P + c.period;
        for (let k = 0; k < s.duration; k++) {
          const slot = base + k;
          roomPressure[c.roomIndex * T + slot] += w;
          for (const g of s.groupIndices) groupPressure[g * T + slot] += w;
          for (const f of s.facultyIndices) facultyPressure[f * T + slot] += w;
        }
      }
    }
    return { roomPressure, groupPressure, facultyPressure };
  }

  function scorePlacement(s, c, pressure) {
    const d = c.dayIndex;
    let score = weights.globalBalance * (2 * daySessionLoad[d] + 1);
    for (const g of s.groupIndices) {
      const current = groupDayLoad[g * D + d];
      // Prefer periods that this group has used less often across the week
      for (let k = 0; k < s.duration; k++) {
        const periodIndex = c.period + k;
        const currentPeriodLoad = groupPeriodLoad[g * P + periodIndex];

        score += weights.periodBalance * (2 * currentPeriodLoad + 1);
      }
      score += weights.groupBalance * (2 * current * s.duration + s.duration ** 2);
      const allowedSoft = Math.ceil(groupWeekPeriods[g] / D) + 1;
      const over = Math.max(0, current + s.duration - allowedSoft);
      score += weights.groupOverload * over ** 2;
      score += weights.sameCourseDay * (subjectDayCount.get(subjectKey(s, g, d)) || 0);
      // Mildly discourage one isolated single-period class; this does not
      // optimize timetable gaps, which the requirements explicitly exclude.
      if (s.duration === 1 && current === 0) score += weights.isolatedClass;
    }
    for (const f of s.facultyIndices) {
      const current = facultyDayLoad[f * D + d];
      score += weights.facultyBalance * (2 * current * s.duration + s.duration ** 2);
      if (faculty[f].preferredDays.size && !faculty[f].preferredDays.has(days[d])) {
        score += weights.preferredDays;
      }
    }
    if (s.preferredDays.length && !s.preferredDays.includes(days[d])) {
      score += weights.preferredDays;
    }
    if (s.isLab) score += weights.labBalance * (2 * labDayLoad[d] + 1);
    let lcv = 0;
    for (let k = 0; k < s.duration; k++) {
      const slot = d * P + c.period + k;
      lcv += pressure.roomPressure[c.roomIndex * T + slot];
      for (const g of s.groupIndices) lcv += pressure.groupPressure[g * T + slot];
      for (const f of s.facultyIndices) lcv += pressure.facultyPressure[f * T + slot];
    }
    return score + weights.lcv * lcv;
  }

  function forwardCheck(chosen, selected) {
    const updated = [];
    for (let i = 0; i < n; i++) {
      if (i === chosen || assigned[i]) continue;
      const s = sessions[i];
      const direct = sharesDirect[chosen][i] === 1;
      const roomAffected = s.roomSet.has(selected.roomIndex);
      if (!direct && !roomAffected) continue;
      const old = domains[i];
      let next = null;
      for (let k = 0; k < old.length; k++) {
        const choiceIndex = old[k];
        const c = s.choices[choiceIndex];
        // Only the selected day has changed; all other days remain valid.
        let valid = true;
        if (c.dayIndex === selected.dayIndex) {
          if (direct) valid = isFeasible(s, c);
          else if (c.roomIndex === selected.roomIndex) {
            valid = c.period + s.duration <= selected.period ||
              selected.period + sessions[chosen].duration <= c.period;
          }
        }
        if (!valid) {
          if (next === null) next = old.slice(0, k);
        } else if (next !== null) next.push(choiceIndex);
      }
      if (next !== null) {
        updated.push([i, old]);
        domains[i] = next;
        if (next.length === 0) return { valid: false, updated };
      }
    }
    return { valid: true, updated };
  }
  function restore(updated) {
    for (let i = updated.length - 1; i >= 0; i--) {
      const [sessionIndex, previousDomain] = updated[i];
      domains[sessionIndex] = previousDomain;
    }
  }

  function search(depth) {
    if (depth === n) return true;
    if (Date.now() > deadline) { stop = "TIMEOUT"; return false; }
    if (nodesExplored >= maxNodes) { stop = "SEARCH_LIMIT"; return false; }
    const selectedIndex = chooseVariable();
    if (selectedIndex === -2) return false;
    const s = sessions[selectedIndex];
    const pressure = buildLCVPressure(selectedIndex);
    const ordered = domains[selectedIndex].map(choiceIndex => ({
      choiceIndex,
      score: scorePlacement(s, s.choices[choiceIndex], pressure),
    })).sort((a, b) => a.score - b.score || a.choiceIndex - b.choiceIndex);
    assigned[selectedIndex] = 1;
    for (const candidate of ordered) {
      if (Date.now() > deadline) { stop = "TIMEOUT"; break; }
      const choice = s.choices[candidate.choiceIndex];
      if (!isFeasible(s, choice)) continue;
      nodesExplored++;
      apply(s, choice, 1);
      assignments[selectedIndex] = choice;
      const fc = forwardCheck(selectedIndex, choice);
      const succeeded = fc.valid && search(depth + 1);
      restore(fc.updated);
      if (succeeded) return true;
      assignments[selectedIndex] = undefined;
      apply(s, choice, -1);
      backtracks++;
      if (stop) break;
    }
    assigned[selectedIndex] = 0;
    return false;
  }

  if (n === 0) {
    return { status: "SUCCESS", timetable: [], totalSessions: 0,
      nodesExplored: 0, backtracks: 0, timeMs: Date.now() - start };
  }
  const success = search(0);
  const timeMs = Date.now() - start;
  if (!success) {
    return { status: stop ?? "NO_SOLUTION", timetable: [], totalSessions: n,
      nodesExplored, backtracks, timeMs,
      errors: [stop === "TIMEOUT" ? "Solver timeout reached" :
        stop === "SEARCH_LIMIT" ? "Node exploration limit reached" :
          "No timetable satisfies the specified hard constraints"] };
  }
  const timetable = sessions.map((s, i) => {
    const c = assignments[i];
    // Expose only public session fields, not internal occupancy/domain state.
    return {
      id: s.id, offeringId: s.offeringId, courseId: s.courseId,
      groupIds: [...s.groupIds], facultyIds: [...s.facultyIds],
      duration: s.duration, roomTypes: [...s.roomTypes], isLab: s.isLab,
      day: days[c.dayIndex], period: c.period, roomId: rooms[c.roomIndex].id,
    };
  });
  const dayDistribution = Object.fromEntries(days.map(day => [day, 0]));
  const teachingPeriodsByDay = Object.fromEntries(days.map(day => [day, 0]));
  for (const s of timetable) {
    dayDistribution[s.day]++;
    teachingPeriodsByDay[s.day] += s.duration;
  }
  return {
    status: "SUCCESS", timetable, totalSessions: n, nodesExplored, backtracks,
    timeMs, elapsedMs: timeMs, dayDistribution, teachingPeriodsByDay,
  };
}

module.exports = { generateTimetable, createSessions, DEFAULT_TIMEOUT_MS, DEFAULT_SOFT_WEIGHTS: DAY_WEIGHTS };
