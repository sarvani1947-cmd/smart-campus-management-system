'use strict';
/**
 * Synthetic, reproducible Level-2 university benchmark data.
 * 4 departments x 3 semesters x 2 sections = 24 groups.
 * 40 faculty, 12 lecture halls, 8 labs, 96 offerings, 240 sessions.
 * Periods are zero-indexed; period 3 is the break.
 * No equipment, faculty/group unavailable-slot or gap-minimization fields.
 */
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const periodsPerDay = 7;
const breakPeriod = 3;
const departments = ['CSE', 'ECE', 'MECH', 'CIVIL'];
const groups = [];
for (const department of departments) {
  for (const semester of [3, 5, 7]) {
    for (const section of ['A', 'B']) {
      groups.push({ id: `${department}_${semester}_${section}`, department, semester, section, strength: 30 });
    }
  }
}
const faculty = Array.from({ length: 40 }, (_, i) => ({
  id: `F${i + 1}`, maxPeriodsPerDay: 5, maxConsecutivePeriods: 3
}));
const rooms = [
  ...Array.from({ length: 12 }, (_, i) => ({ id: `LH${i + 1}`, type: 'LECTURE', capacity: 60 })),
  ...Array.from({ length: 4 }, (_, i) => ({ id: `CL${i + 1}`, type: 'COMPUTER_LAB', capacity: 35 })),
  ...Array.from({ length: 4 }, (_, i) => ({ id: `EL${i + 1}`, type: 'ENGINEERING_LAB', capacity: 35 }))
];
const courseOfferings = [];
let facultyCursor = 0;
for (const group of groups) {
  for (let subject = 1; subject <= 3; subject++) {
    courseOfferings.push({
      id: `${group.id}_T${subject}`,
      courseId: `${group.department}_THEORY_${subject}`,
      groupIds: [group.id],
      facultyIds: [`F${1 + (facultyCursor++ % faculty.length)}`],
      weeklySessions: 3,
      duration: 1,
      roomTypes: ['LECTURE']
    });
  }
  const labType = group.department === 'CSE' ? 'COMPUTER_LAB' : 'ENGINEERING_LAB';
  courseOfferings.push({
    id: `${group.id}_LAB`,
    courseId: `${group.department}_PRACTICAL`,
    groupIds: [group.id],
    facultyIds: [`F${1 + (facultyCursor++ % faculty.length)}`],
    weeklySessions: 1,
    duration: 2,
    roomTypes: [labType],
    isLab: true
  });
}
module.exports = { days, periodsPerDay, breakPeriod, departments, groups, faculty, rooms, courseOfferings };
