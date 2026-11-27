# College Management System – Timetable Generator

A full-stack MERN (MongoDB, Express, React, Node.js) web application with **role-based login** and an **automatic university timetable generator**. The generator models timetabling as a Constraint Satisfaction Problem (CSP) and produces clash-free weekly timetables for multiple departments, semesters, sections, faculty members and rooms.

## Features

### Role-Based Authentication
- Separate login pages for **Admin**, **Teacher** and **Student**.
- Passwords hashed with **Bcrypt**; each role is routed to its own protected dashboard.
- **Admin** – generates and manages the institution timetable.
- **Teacher** – views their personal teaching schedule.
- **Student** – views the timetable for their class group (department / semester / section).

### Automatic Timetable Generator
- **CSP solver** using backtracking with:
  - **MRV** (Minimum Remaining Values) variable ordering
  - **Degree heuristic** as a tie-breaker
  - **Approximate LCV** (Least Constraining Value) ordering
  - **Forward checking** with reversible domain pruning
  - Configurable timeout (default 120 s) and node limit
- **Hard constraints** (never violated):
  1. Sessions only on working days and within the daily period range
  2. No session during the break period
  3. No room double-booking
  4. No faculty clash
  5. No student group clash (including shared interdisciplinary electives)
  6. Room capacity ≥ combined group strength
  7. Room type matches the session (lecture hall, computer lab, engineering lab)
  8. Faculty maximum periods per day
  9. Faculty maximum consecutive periods
  10. Multi-period labs scheduled in contiguous periods
  11. Exact number of weekly sessions for every course offering
  12. Fixed day/period/room assignments respected
- **Soft constraints** (optimised by placement scoring, weights configurable):
  even spread across the week, balanced daily load per group and per faculty, avoiding the same subject twice a day, preferred days, avoiding overloaded days, spreading labs, and discouraging isolated single classes.
- **Independent verifier** that re-checks every hard constraint without reusing the solver's logic and reports soft-constraint metrics.

## Tech Stack
- **Node.js / JavaScript** – runtime and timetable engine (no external solver libraries)
- **MongoDB & Mongoose** – user accounts and timetable storage
- **Express.js** – REST API and authentication routes
- **React.js & React Router DOM** – login pages and role-based dashboards
- **Redux Toolkit & React-Redux** – authentication state
- **Material-UI (MUI)** – UI components
- **Axios, Bcrypt, Dotenv** – HTTP client, password hashing, environment config

## Timetable Module Files

| File | Purpose |
|------|---------|
| `universityData.js` | Sample input: days, periods, break, groups, faculty, rooms and course offerings |
| `solver.js` | CSP solver – `generateTimetable(data, options)` and `createSessions(data)` |
| `constraints.js` | `canAssign()` – checks a single placement against the hard constraints |
| `verifyTimetable.js` | `verifyTimetable(data, timetable)` – independent validation and soft-constraint statistics |
| `displayTimetable.js` | Command-line demo that generates, verifies and prints a timetable for every group |

### Sample Dataset (`universityData.js`)
- 5 working days, 7 periods per day (09:00–16:00), lunch break at period 3 (12:00–13:00)
- 12 groups: CSE, ECE and MECH – semesters 3 and 5 – sections A and B (30 students each)
- 24 faculty members (max 5 periods/day, max 3 consecutive)
- 12 rooms: 8 lecture halls, 2 computer labs, 2 engineering labs
- Per group: 4 theory courses (3 sessions/week) and 1 two-period practical lab
- 3 interdisciplinary electives shared across departments

## Installation
```bash
git clone https://github.com/Adithya-P-Vishwamitra/MERN-based-College-Management-System.git
cd MERN-based-College-Management-System

# Backend dependencies
cd server
npm install
cd ..

# Frontend dependencies
cd client
npm install
cd ..
```

## Usage

### Run the web application
```bash
# 1. Create server/.env
# MONGO_URL=your_mongodb_connection_string
# PORT=5000

# 2. Start the backend (port 5000)
cd server
npm start

# 3. In a second terminal, start the frontend (port 3000)
cd client
npm start
```
Open `http://localhost:3000` and log in as Admin, Teacher or Student.

### Run the timetable generator from the command line
Requires Node.js 18 or later. From the folder containing the timetable files:
```bash
node displayTimetable.js
```
This prints the solver status, the verification result, a timetable grid for each group and the day-wise session distribution.

### Use the generator in code
```js
const data = require("./universityData");
const { generateTimetable } = require("./solver");
const { verifyTimetable } = require("./verifyTimetable");

const result = generateTimetable(data, { timeoutMs: 120000 });

if (result.status === "SUCCESS") {
  const report = verifyTimetable(data, result.timetable);
  console.log(report.valid, report.errors);
}
```
`result.status` is one of `SUCCESS`, `NO_SOLUTION`, `TIMEOUT`, `SEARCH_LIMIT` or `INVALID_INPUT`.

## Out of Scope
Room equipment, faculty/group unavailable slots, faculty–course eligibility, room unavailability and student/faculty idle gaps are not currently enforced.

## Author
Adithya-P-Vishwamitra