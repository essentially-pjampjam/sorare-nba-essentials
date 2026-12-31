import { expect, it } from "vitest";
import { escapeCsvCell } from "./csv";

it("writes CSV cells that no spreadsheet runs as a formula", () => {
  expect(["=HYPERLINK(1)", "@x", "-2+3", "+cmd"].map(escapeCsvCell)).toEqual(["'=HYPERLINK(1)", "'@x", "'-2+3", "'+cmd"]);
  expect([-12.5, "-12.50", "+5%", "Luka, D.", 'a"b', null].map(escapeCsvCell)).toEqual(["-12.5", "-12.50", "+5%", '"Luka, D."', '"a""b"', ""]);
});
