/**
 * The columns a seed file must have, by Gellish column ID: the ones the
 * seed loader reads into a fact (batch.service.ts loadFactsToPostgres).
 * The Gellish import pads its files to this list (#18). Kept free of
 * imports, so the import CLI doesn't load the loader's NestJS and
 * database code to read it (#15).
 */
export const SEED_REQUIRED_COLUMNS = [
  "0",
  "69",
  "54",
  "71",
  "16",
  "2",
  "44",
  "101",
  "1",
  "60",
  "3",
  "15",
  "45",
  "201",
  "65",
  "4",
  "66",
  "7",
  "14",
  "8",
  "67",
  "9",
  "10",
  "12",
  "13",
  "50",
  "68",
];

/**
 * The UID cells every fact row must fill, with what each names: a row
 * with one of them empty can't be a fact, so it refuses the run (#15).
 */
export const SEED_ESSENTIAL_UID_COLUMNS: Record<string, string> = {
  "1": "fact UID",
  "2": "left object UID",
  "60": "relation UID",
  "15": "right object UID",
};
