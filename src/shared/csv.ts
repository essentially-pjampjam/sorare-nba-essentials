/** One CSV cell. Text that a spreadsheet would run as a formula gets an apostrophe; numbers stay numbers. */
export function escapeCsvCell(val: string | number | null | undefined): string {
  let s = val === null || val === undefined ? "" : String(val);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?%?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
