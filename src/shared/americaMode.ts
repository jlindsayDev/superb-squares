import type { PurchaseMode } from './types.ts';

export type AxisNumbers = (number | null)[];

export interface GridCellSnapshot {
  id: number;
  rowIndex: number;
  colIndex: number;
  supporterId: number | null;
  supporterName?: string | null;
  transactionId?: number | null;
  purchaseMode: PurchaseMode | null;
  assignedAt?: string | null;
}

export type AmericaModeAvailabilityStatus =
  | 'open'
  | 'relocate_standard'
  | 'taken_america_mode'
  | 'taken_locked'
  | 'board_full';

export interface AmericaModeEvaluation {
  status: AmericaModeAvailabilityStatus;
  existingColIndex: number | null;
  existingRowIndex: number | null;
  ownerName: string | null;
  openCandidates: GridCellSnapshot[];
  relocatableCandidates: GridCellSnapshot[];
  openRelocationTargets: GridCellSnapshot[];
}

export interface AmericaModeAssignmentPlan {
  targetCell: GridCellSnapshot;
  relocation: {
    fromCell: GridCellSnapshot;
    toOpenCell: GridCellSnapshot;
  } | null;
  nextColNumbers: AxisNumbers;
  nextRowNumbers: AxisNumbers;
  newlyRevealedCol: boolean;
  newlyRevealedRow: boolean;
  teamADigit: number;
  teamBDigit: number;
}

export function normalizeAxisNumbers(raw: (number | null)[] | null | undefined): AxisNumbers {
  const result: AxisNumbers = Array(10).fill(null);
  if (!Array.isArray(raw)) return result;
  for (let i = 0; i < 10; i++) {
    const val = raw[i];
    if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 9) {
      result[i] = val;
    }
  }
  return result;
}

export function parseAxisNumbersJson(rawJson: string | null | undefined): AxisNumbers | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return null;
    const normalized = normalizeAxisNumbers(parsed as (number | null)[]);
    return normalized.some((v) => v !== null) ? normalized : null;
  } catch {
    return null;
  }
}

export function countRevealedAxisNumbers(axis: (number | null)[] | null | undefined): number {
  if (!Array.isArray(axis)) return 0;
  return axis.filter((v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 9).length;
}

export function isValidDigit(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9;
}

export function evaluateAmericaModePair(params: {
  teamADigit: number;
  teamBDigit: number;
  colNumbers: (number | null)[] | null;
  rowNumbers: (number | null)[] | null;
  numbersLocked: boolean;
  squares: GridCellSnapshot[];
}): AmericaModeEvaluation {
  const { teamADigit, teamBDigit, numbersLocked, squares } = params;
  const cols = normalizeAxisNumbers(params.colNumbers);
  const rows = normalizeAxisNumbers(params.rowNumbers);

  const existingColIdx = cols.indexOf(teamADigit);
  const existingRowIdx = rows.indexOf(teamBDigit);
  const existingColIndex = existingColIdx >= 0 ? existingColIdx : null;
  const existingRowIndex = existingRowIdx >= 0 ? existingRowIdx : null;

  const cellMap = new Map<string, GridCellSnapshot>();
  const allOpenCells: GridCellSnapshot[] = [];
  for (const sq of squares) {
    cellMap.set(`${sq.rowIndex}-${sq.colIndex}`, sq);
    if (sq.supporterId === null) {
      allOpenCells.push(sq);
    }
  }

  const candidateCols: number[] =
    existingColIndex !== null
      ? [existingColIndex]
      : cols.map((v, idx) => (v === null ? idx : -1)).filter((idx) => idx >= 0);

  const candidateRows: number[] =
    existingRowIndex !== null
      ? [existingRowIndex]
      : rows.map((v, idx) => (v === null ? idx : -1)).filter((idx) => idx >= 0);

  const openCandidates: GridCellSnapshot[] = [];
  const relocatableCandidates: GridCellSnapshot[] = [];
  let blockingOwner: string | null = null;
  let hasAmericaModeConflict = false;

  for (const r of candidateRows) {
    for (const c of candidateCols) {
      const cell = cellMap.get(`${r}-${c}`);
      if (!cell) continue;
      if (cell.supporterId === null) {
        openCandidates.push(cell);
      } else if (cell.purchaseMode === 'america_mode') {
        hasAmericaModeConflict = true;
        if (!blockingOwner && cell.supporterName) {
          blockingOwner = cell.supporterName;
        }
      } else if (!numbersLocked) {
        relocatableCandidates.push(cell);
        if (!blockingOwner && cell.supporterName) {
          blockingOwner = cell.supporterName;
        }
      } else if (!blockingOwner && cell.supporterName) {
        blockingOwner = cell.supporterName;
      }
    }
  }

  if (openCandidates.length > 0) {
    return {
      status: 'open',
      existingColIndex,
      existingRowIndex,
      ownerName: null,
      openCandidates,
      relocatableCandidates,
      openRelocationTargets: allOpenCells,
    };
  }

  if (!numbersLocked && relocatableCandidates.length > 0) {
    if (allOpenCells.length === 0) {
      return {
        status: 'board_full',
        existingColIndex,
        existingRowIndex,
        ownerName: blockingOwner,
        openCandidates,
        relocatableCandidates,
        openRelocationTargets: [],
      };
    }

    // Prefer relocating a bumped standard square to an open cell on unrevealed axes
    const unrevealedOpenTargets = allOpenCells.filter(
      (sq) => cols[sq.colIndex] === null && rows[sq.rowIndex] === null
    );
    return {
      status: 'relocate_standard',
      existingColIndex,
      existingRowIndex,
      ownerName: relocatableCandidates[0].supporterName ?? blockingOwner,
      openCandidates,
      relocatableCandidates,
      openRelocationTargets:
        unrevealedOpenTargets.length > 0 ? unrevealedOpenTargets : allOpenCells,
    };
  }

  if (hasAmericaModeConflict) {
    return {
      status: 'taken_america_mode',
      existingColIndex,
      existingRowIndex,
      ownerName: blockingOwner,
      openCandidates: [],
      relocatableCandidates: [],
      openRelocationTargets: [],
    };
  }

  return {
    status: numbersLocked ? 'taken_locked' : 'board_full',
    existingColIndex,
    existingRowIndex,
    ownerName: blockingOwner,
    openCandidates: [],
    relocatableCandidates: [],
    openRelocationTargets: [],
  };
}

export function planAmericaModeAssignment(params: {
  teamADigit: number;
  teamBDigit: number;
  colNumbers: (number | null)[] | null;
  rowNumbers: (number | null)[] | null;
  numbersLocked: boolean;
  squares: GridCellSnapshot[];
  shuffle: <T>(items: T[]) => T[];
}):
  | { ok: true; plan: AmericaModeAssignmentPlan }
  | { ok: false; code: Exclude<AmericaModeAvailabilityStatus, 'open' | 'relocate_standard'>; ownerName: string | null } {
  const { teamADigit, teamBDigit, shuffle } = params;
  const evaluation = evaluateAmericaModePair(params);

  if (evaluation.status !== 'open' && evaluation.status !== 'relocate_standard') {
    return {
      ok: false,
      code: evaluation.status,
      ownerName: evaluation.ownerName,
    };
  }

  const nextColNumbers = normalizeAxisNumbers(params.colNumbers);
  const nextRowNumbers = normalizeAxisNumbers(params.rowNumbers);

  let targetCell: GridCellSnapshot;
  let relocation: AmericaModeAssignmentPlan['relocation'] = null;

  if (evaluation.status === 'open') {
    targetCell = shuffle(evaluation.openCandidates)[0];
  } else {
    const bumpedCell = shuffle(evaluation.relocatableCandidates)[0];
    // Re-filter relocation targets excluding bumpedCell's own newly revealed row/col if possible
    const preferredOpen = evaluation.openRelocationTargets.filter(
      (sq) => sq.rowIndex !== bumpedCell.rowIndex && sq.colIndex !== bumpedCell.colIndex
    );
    const targetPool =
      preferredOpen.length > 0 ? preferredOpen : evaluation.openRelocationTargets;
    const toOpenCell = shuffle(targetPool)[0];

    targetCell = bumpedCell;
    relocation = {
      fromCell: bumpedCell,
      toOpenCell,
    };
  }

  const newlyRevealedCol = nextColNumbers[targetCell.colIndex] === null;
  const newlyRevealedRow = nextRowNumbers[targetCell.rowIndex] === null;

  nextColNumbers[targetCell.colIndex] = teamADigit;
  nextRowNumbers[targetCell.rowIndex] = teamBDigit;

  return {
    ok: true,
    plan: {
      targetCell,
      relocation,
      nextColNumbers,
      nextRowNumbers,
      newlyRevealedCol,
      newlyRevealedRow,
      teamADigit,
      teamBDigit,
    },
  };
}

export function fillRemainingAxisNumbers(
  currentAxis: (number | null)[] | null | undefined,
  shuffle: <T>(items: T[]) => T[]
): number[] {
  const base = normalizeAxisNumbers(currentAxis);
  const used = new Set<number>();
  for (const digit of base) {
    if (digit !== null) used.add(digit);
  }
  const missingDigits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !used.has(d));
  const shuffledMissing = shuffle(missingDigits);

  let cursor = 0;
  return base.map((digit) => {
    if (digit !== null) return digit;
    return shuffledMissing[cursor++];
  });
}
