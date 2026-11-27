'use strict';
/**
 * Level-2 university timetable hard constraints.
 * canAssign(session, placement, timetable, data) checks a single proposed
 * placement against all locally testable hard constraints.
 * The solver and independent verifier enforce complete weekly counts.
 * Deliberately excluded: equipment, faculty/group unavailable slots.
 */
function list(v) { return v == null ? [] : Array.isArray(v) ? v : [v]; }
function ids(v) { return list(v).map(x => String(x && typeof x === 'object' ? x.id : x)); }
function type(v) {
  const s = String(v ?? '').toUpperCase().replace(/[\s-]+/g, '_');
  if (/LECTURE|THEORY|CLASSROOM/.test(s)) return 'LECTURE';
  if (/COMPUTER|COMP_LAB|CS_LAB/.test(s)) return 'COMPUTER_LAB';
  if (/ENGINEERING|ENGG|HARDWARE/.test(s)) return 'ENGINEERING_LAB';
  return s;
}
function overlaps(a, b) {
  return a.day === b.day && a.period < b.period + (b.duration ?? 1) &&
    b.period < a.period + (a.duration ?? 1);
}
function sharesAny(a, b) {
  const set = new Set(ids(a));
  return ids(b).some(id => set.has(id));
}
function canAssign(session, placement, timetable, data) {
  if (!session || !placement || !data || !Array.isArray(timetable)) return false;
  const day = placement.day ?? session.day;
  const period = placement.period ?? session.period;
  const roomId = placement.roomId ?? session.roomId;
  const duration = session.duration ?? 1;
  const days = data.days ?? [];
  const periods = data.periodsPerDay;
  if (!days.includes(day) || !Number.isInteger(period) ||
      !Number.isInteger(duration) || duration < 1 ||
      period < 0 || period + duration > periods) return false;
  const breaks = new Set(list(data.breakPeriods ?? data.breakPeriod));
  for (let p = period; p < period + duration; p++) if (breaks.has(p)) return false;
  const room = (data.rooms ?? []).find(r => String(r.id) === String(roomId));
  if (!room) return false;
  const required = list(session.roomTypes ?? session.roomType).map(type);
  const actual = type(room.type ?? room.roomType);
  if (required.length && !required.some(t => t === actual ||
      (t === 'LAB' && (actual === 'LAB' || actual.endsWith('_LAB'))))) return false;
  const groupIds = ids(session.groupIds ?? session.groupId);
  const facultyIds = ids(session.facultyIds ?? session.facultyId);
  if (!groupIds.length || !facultyIds.length) return false;
  const groupMap = new Map((data.groups ?? []).map(g => [String(g.id), g]));
  const facultyMap = new Map((data.faculty ?? []).map(f => [String(f.id), f]));
  if (groupIds.some(id => !groupMap.has(id)) || facultyIds.some(id => !facultyMap.has(id))) return false;
  const capacity = groupIds.reduce((sum, id) => {
    const g = groupMap.get(id);
    return sum + (g.strength ?? g.studentCount ?? g.size ?? 0);
  }, 0);
  if (!Number.isFinite(capacity) || capacity <= 0 || room.capacity < capacity) return false;
  const fixed = session.fixed;
  if (fixed && ((fixed.day != null && fixed.day !== day) ||
      (fixed.period != null && fixed.period !== period) ||
      (fixed.roomId != null && String(fixed.roomId) !== String(roomId)))) return false;
  const candidate = { day, period, duration };
  for (const other of timetable) {
    if (!other || (other === session)) continue;
    if (!overlaps(candidate, other)) continue;
    if (String(other.roomId) === String(roomId) ||
        sharesAny(facultyIds, other.facultyIds ?? other.facultyId) ||
        sharesAny(groupIds, other.groupIds ?? other.groupId)) return false;
  }
  for (const facultyId of facultyIds) {
    const f = facultyMap.get(facultyId);
    const daily = timetable.filter(s => s.day === day &&
      ids(s.facultyIds ?? s.facultyId).includes(facultyId));
    const total = duration + daily.reduce((n, s) => n + (s.duration ?? 1), 0);
    if (f.maxPeriodsPerDay != null && total > f.maxPeriodsPerDay) return false;
    if (f.maxConsecutivePeriods != null) {
      const occupied = new Set();
      for (const s of daily) for (let p = s.period; p < s.period + (s.duration ?? 1); p++) occupied.add(p);
      for (let p = period; p < period + duration; p++) occupied.add(p);
      let streak = 0;
      for (let p = 0; p < periods; p++) {
        streak = breaks.has(p) ? 0 : occupied.has(p) ? streak + 1 : 0;
        if (streak > f.maxConsecutivePeriods) return false;
      }
    }
  }
  return true;
}
module.exports = { canAssign, overlaps, sharesAny };
