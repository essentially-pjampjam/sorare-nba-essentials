import type { SetBoardSnapshot, SquadSnapshot } from "./types";

/** v2: earlier readings could hold the Football board. */
export const SET_BOARD_KEY = "set_board_snapshot_v2";
export const SQUAD_SNAPSHOT_KEY = "squad_snapshot_v2";

type Change = { oldValue?: unknown; newValue?: unknown };

const boardState = (v: unknown) => {
  const b = v as SetBoardSnapshot | undefined;
  return JSON.stringify([b?.soloSteps, b?.teamIds, b?.teams]);
};
const squadState = (v: unknown) => {
  const s = v as SquadSnapshot | undefined;
  return JSON.stringify([s?.steps, s?.playsCurrentMatchday]);
};

/** True when a new reading says something else. Every look at a page saves again, mostly the same. */
export function setPagesChanged(changes: Record<string, Change>): boolean {
  const board = changes[SET_BOARD_KEY];
  const squad = changes[SQUAD_SNAPSHOT_KEY];
  return (
    (board !== undefined && boardState(board.oldValue) !== boardState(board.newValue)) ||
    (squad !== undefined && squadState(squad.oldValue) !== squadState(squad.newValue))
  );
}
