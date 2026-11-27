
const { parse } = require("csv-parse/sync");

const parseCSV = (file) => {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new Error("CSV file is missing or invalid");
  }

  const content = file.buffer.toString("utf8");

  if (!content.trim()) {
    throw new Error("CSV file is empty");
  }

  const records = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    bom: true,
    relax_column_count: false
  });

  if (records.length === 0) {
    throw new Error("CSV file contains no data rows");
  }

  return records;
};

module.exports = { parseCSV };
