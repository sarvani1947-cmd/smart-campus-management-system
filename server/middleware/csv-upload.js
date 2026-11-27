
const multer = require("multer");

const allowedFields = [
  "students",
  "faculty",
  "rooms",
  "groups",
  "courses"
];

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  if (!allowedFields.includes(file.fieldname)) {
    return cb(new Error("Unexpected CSV field"));
  }

  const extension = file.originalname
    .toLowerCase()
    .split(".")
    .pop();

  if (extension !== "csv") {
    return cb(new Error("Only CSV files are allowed"));
  }

  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 5
  }
});

const uploadTimetableCSVs = upload.fields(
  allowedFields.map((name) => ({
    name,
    maxCount: 1
  }))
);

module.exports = {
  uploadTimetableCSVs
};
