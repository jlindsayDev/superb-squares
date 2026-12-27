export type PurchaseMode = 'standard' | 'america_mode';

export type QuarterKey = 'Q1' | 'Q2' | 'Q3' | 'Q4';

export interface OrganizationSummary {
  id: string;
  subdomain: string;
  name: string;
  shortMark: string;
}

export interface BoardConfig {
  orgId: string;
  orgSubdomain: string;
  orgName: string;
  orgSubtitle: string;
  orgShortMark: string;
  fundraiserNote: string;
  customPickEnabled: boolean;
  customPickLabel: string;
  teamAName: string;
  teamBName: string;
  squarePriceCents: number;
  americaModePriceCents: number;
  potSplitPercent: number;
  fixedPrizePoolCents: number;
  numbersLocked: boolean;
  colNumbers: (number | null)[] | null;
  rowNumbers: (number | null)[] | null;
  venmoHandle: string;
  venmoUrl: string;
  contactPrimary: string;
  contactSecondary: string;
  q1Pct: number;
  q2Pct: number;
  q3Pct: number;
  q4Pct: number;
}

export interface SquareCell {
  id: number;
  rowIndex: number;
  colIndex: number;
  supporterId: number | null;
  supporterName: string | null;
  purchaseMode: PurchaseMode | null;
  assignedAt: string | null;
  winningQuarters: QuarterKey[];
}

export interface QuarterResult {
  quarter: QuarterKey;
  label: string;
  payoutPercent: number;
  teamAScore: number | null;
  teamBScore: number | null;
  teamADigit: number | null;
  teamBDigit: number | null;
  isFinalized: boolean;
  prizeCents: number;
  winningSquare: {
    rowIndex: number;
    colIndex: number;
    supporterId: number | null;
    supporterName: string | null;
    purchaseMode: PurchaseMode | null;
  } | null;
}

export interface TopSupporter {
  supporterId: number;
  name: string;
  totalSquares: number;
  standardSquares: number;
  americaModeSquares: number;
  totalDonatedCents: number;
}

export interface BoardStats {
  totalSquares: number;
  squaresSold: number;
  squaresRemaining: number;
  standardSquaresSold: number;
  americaModeSquaresSold: number;
  totalCollectedCents: number;
  prizePotCents: number;
  organizerNetCents: number;
}

export interface PublicBoardResponse {
  config: BoardConfig;
  stats: BoardStats;
  squares: SquareCell[];
  quarters: QuarterResult[];
  topSupporters: TopSupporter[];
  previewBoards?: OrganizationSummary[];
}

export interface SupporterRecord {
  id: number;
  name: string;
  contact: string;
  createdAt: string;
  totalSquares: number;
  totalDonatedCents: number;
}

export interface TransactionRecord {
  id: number;
  supporterId: number;
  supporterName: string;
  supporterContact: string;
  purchaseMode: PurchaseMode;
  squareCount: number;
  amountPaidCents: number;
  potCents: number;
  organizerCents: number;
  paymentMethod: string;
  notes: string;
  createdAt: string;
  assignedSquares: { rowIndex: number; colIndex: number }[];
}

export interface PasskeyRecord {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PasskeyInviteRecord {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
}

export interface InviteStatusResponse {
  valid: boolean;
  label: string | null;
  orgId?: string;
  orgName?: string;
  orgSubtitle?: string;
  orgShortMark?: string;
  error?: string;
}

export interface AdminOverviewResponse extends PublicBoardResponse {
  supporters: SupporterRecord[];
  transactions: TransactionRecord[];
  passkeys: PasskeyRecord[];
  invites: PasskeyInviteRecord[];
}

export interface AuthStatusResponse {
  orgId: string;
  orgName: string;
  orgSubtitle: string;
  orgShortMark: string;
  hasPasskeys: boolean;
  authenticated: boolean;
  passkeyLabel: string | null;
  previewBoards?: OrganizationSummary[];
}
