import QRCode from 'qrcode';
import type { PublicBoardResponse, SquareCell } from '../shared/types.ts';
import { formatDollars, getSquareNumber } from './format.ts';
import { HOTSHOTS_BRAND_ASSETS, HOTSHOTS_QR_COLOR } from './orgTheme.ts';

export interface GeneratedBoardImage {
  dataUrl: string;
  blob: Blob;
  filename: string;
  width: number;
  height: number;
}

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 1520;

const PALETTE = {
  bgDeep: '#24144D',
  bgPurple: '#352068',
  bgPlum: '#2E1854',
  cream: '#FFF2E1',
  creamSoft: '#F6E7D5',
  cellOpen: '#FFFBF5',
  cellClaimed: '#EFE6FA',
  cellWinner: '#352068',
  cellBorder: '#352068',
  inkDark: '#26133D',
  inkMuted: '#6A5384',
  gold: '#FFC65C',
  orange: '#FF8A00',
  coral: '#FF4D4D',
  cardBg: '#2B1856',
  cardBorder: 'rgba(255, 198, 92, 0.35)',
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawSunsetBar(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, stripeHeight = 4): void {
  const colors = [PALETTE.gold, PALETTE.orange, PALETTE.coral];
  colors.forEach((color, idx) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y + idx * stripeHeight, width, stripeHeight);
  });
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function splitNameLines(ctx: CanvasRenderingContext2D, name: string, maxWidth: number): string[] {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) return [];

  const words = clean.split(' ');
  if (words.length === 1) {
    return [truncateToWidth(ctx, words[0], maxWidth)];
  }

  // Prefer natural 2-line split (e.g. First Name / Last Name) when it looks cleaner in a square cell
  if (words.length === 2) {
    return [
      truncateToWidth(ctx, words[0], maxWidth),
      truncateToWidth(ctx, words[1], maxWidth),
    ];
  }

  // For 3+ words, balance into 2 lines
  let bestSplit = 1;
  let bestMax = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const line1 = words.slice(0, i).join(' ');
    const line2 = words.slice(i).join(' ');
    const w = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
    if (w < bestMax) {
      bestMax = w;
      bestSplit = i;
    }
  }

  return [
    truncateToWidth(ctx, words.slice(0, bestSplit).join(' '), maxWidth),
    truncateToWidth(ctx, words.slice(bestSplit).join(' '), maxWidth),
  ];
}

function drawSupporterName(
  ctx: CanvasRenderingContext2D,
  name: string,
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number,
  textColor: string,
  hasWinnerBadge: boolean
): void {
  const maxWidth = cellW - 12;
  const topOffset = 20;
  const bottomPadding = hasWinnerBadge ? 22 : 8;
  const availableCenterY = cellY + topOffset + (cellH - topOffset - bottomPadding) / 2;

  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) return;

  // Choose the largest font size (from 15px down to 11.5px) that fits nicely in 1 or 2 lines
  let chosenFontSize = 14.5;
  let lines: string[] = [];

  for (const size of [15, 13.5, 12.5, 11.5]) {
    ctx.font = `700 ${size}px "Lato", Arial, sans-serif`;
    const words = clean.split(' ');
    if (words.length === 1 && ctx.measureText(clean).width <= maxWidth) {
      chosenFontSize = size;
      lines = [clean];
      break;
    }
    const candidate = splitNameLines(ctx, clean, maxWidth);
    const fitsWithoutEllipsis = candidate.every((l) => !l.endsWith('…'));
    chosenFontSize = size;
    lines = candidate;
    if (fitsWithoutEllipsis) break;
  }

  ctx.font = `700 ${chosenFontSize}px "Lato", Arial, sans-serif`;
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lineHeight = chosenFontSize * 1.18;
  if (lines.length === 1) {
    ctx.fillText(lines[0], cellX + cellW / 2, availableCenterY);
  } else {
    const startY = availableCenterY - lineHeight / 2;
    ctx.fillText(lines[0], cellX + cellW / 2, startY);
    ctx.fillText(lines[1], cellX + cellW / 2, startY + lineHeight);
  }
}

function formatOrganizerList(organizers: string[]): string {
  const clean = organizers.map((o) => o.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} or ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')}, or ${clean[clean.length - 1]}`;
}

function buildFilename(orgName: string): string {
  const slug = orgName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'superbowl';
  const datePart = new Date().toISOString().slice(0, 10);
  return `${slug}-squares-board-${datePart}.png`;
}

export async function generateShareableBoardImage(
  board: PublicBoardResponse
): Promise<GeneratedBoardImage> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if font loading fails
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context for board image.');
  }

  const { config, stats, squares, quarters } = board;

  // 1. Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
  bgGrad.addColorStop(0, PALETTE.bgDeep);
  bgGrad.addColorStop(0.28, PALETTE.bgPurple);
  bgGrad.addColorStop(1, '#211146');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Top & bottom 3-stripe HotShots sunset rules
  drawSunsetBar(ctx, 0, 0, CANVAS_WIDTH, 4);
  drawSunsetBar(ctx, 0, CANVAS_HEIGHT - 12, CANVAS_WIDTH, 4);

  const marginX = 48;
  const contentWidth = CANVAS_WIDTH - marginX * 2;

  // 2. Header section (y: 28 .. 178)
  const headerTop = 34;

  // Eyebrow
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '800 18px "Lato", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`${config.orgName.toUpperCase()} FUNDRAISER`, marginX, headerTop);

  // Main Title with subtle HotShots coral shadow
  const titleY = headerTop + 26;
  ctx.font = '900 58px "Lato", Arial, sans-serif';
  ctx.fillStyle = 'rgba(255, 77, 77, 0.72)';
  ctx.fillText('SUPER BOWL SQUARES', marginX + 3, titleY + 3);
  ctx.fillStyle = PALETTE.cream;
  ctx.fillText('SUPER BOWL SQUARES', marginX, titleY);

  // Event Name & Date subheader
  const eventLine = [config.eventName, config.eventDate]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('  ·  ')
    .toUpperCase();
  if (eventLine) {
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '800 21px "Lato", Arial, sans-serif';
    ctx.fillText(eventLine, marginX, titleY + 70);
  }

  // Right side of header: HotShots cream wordmark + compact price badge
  const wordmarkImg = await loadImage(HOTSHOTS_BRAND_ASSETS.wordmarkCream);
  const priceCardW = 148;
  const priceCardH = 88;
  const priceCardX = CANVAS_WIDTH - marginX - priceCardW;
  const priceCardY = headerTop + 8;

  drawRoundedRect(ctx, priceCardX, priceCardY, priceCardW, priceCardH, 14);
  ctx.fillStyle = 'rgba(255, 242, 225, 0.08)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PALETTE.gold;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '900 38px "Lato", Arial, sans-serif';
  ctx.fillText(formatDollars(config.squarePriceCents), priceCardX + priceCardW / 2, priceCardY + 12);
  ctx.fillStyle = PALETTE.cream;
  ctx.font = '800 13px "Lato", Arial, sans-serif';
  ctx.fillText('PER SQUARE', priceCardX + priceCardW / 2, priceCardY + 59);

  if (wordmarkImg && wordmarkImg.naturalWidth > 0) {
    const targetH = 62;
    const ratio = wordmarkImg.naturalWidth / wordmarkImg.naturalHeight;
    const targetW = Math.min(200, targetH * ratio);
    const drawH = targetW / ratio;
    const logoX = priceCardX - targetW - 22;
    const logoY = priceCardY + (priceCardH - drawH) / 2;
    ctx.drawImage(wordmarkImg, logoX, logoY, targetW, drawH);
  }

  // Subtle horizontal divider under header
  const dividerY = 176;
  const divGrad = ctx.createLinearGradient(marginX, dividerY, marginX + contentWidth, dividerY);
  divGrad.addColorStop(0, PALETTE.gold);
  divGrad.addColorStop(0.5, PALETTE.orange);
  divGrad.addColorStop(1, PALETTE.coral);
  ctx.fillStyle = divGrad;
  ctx.fillRect(marginX, dividerY, contentWidth, 3);

  // 3. 10x10 Grid Section (y: 196 .. 1106)
  const gridOuterX = marginX;
  const gridOuterY = 196;

  const teamBannerThick = 42;
  const digitHeaderSize = 44;
  const cellGap = 3;
  const totalGridW = contentWidth; // 1104px
  // Left side has Team B banner (42) + gap (4) + Row Digit header (44) + gap (4) = 94px
  const leftOffset = teamBannerThick + 4 + digitHeaderSize + 4;
  const cellsAreaW = totalGridW - leftOffset; // 1010px
  const cellW = Math.floor((cellsAreaW - cellGap * 9) / 10); // 98px
  const exactCellsW = cellW * 10 + cellGap * 9; // 1007px
  const cellH = 80;
  const exactCellsH = cellH * 10 + cellGap * 9; // 827px

  const cellsOriginX = gridOuterX + leftOffset + Math.floor((cellsAreaW - exactCellsW) / 2);
  const topBannerY = gridOuterY;
  const colDigitsY = topBannerY + teamBannerThick + 4;
  const cellsOriginY = colDigitsY + digitHeaderSize + 4;

  // Top Team A horizontal banner
  drawRoundedRect(ctx, cellsOriginX, topBannerY, exactCellsW, teamBannerThick, 8);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.fillStyle = PALETTE.bgPurple;
  ctx.font = '900 24px "Lato", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(config.teamAName.toUpperCase(), cellsOriginX + exactCellsW / 2, topBannerY + teamBannerThick / 2 + 1);

  // Left Team B vertical banner
  drawRoundedRect(ctx, gridOuterX, cellsOriginY, teamBannerThick, exactCellsH, 8);
  ctx.fillStyle = PALETTE.orange;
  ctx.fill();
  ctx.save();
  ctx.translate(gridOuterX + teamBannerThick / 2, cellsOriginY + exactCellsH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = PALETTE.bgPurple;
  ctx.font = '900 24px "Lato", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(config.teamBName.toUpperCase(), 0, 1);
  ctx.restore();

  // Corner block
  const cornerX = gridOuterX + teamBannerThick + 4;
  drawRoundedRect(ctx, cornerX, colDigitsY, digitHeaderSize, digitHeaderSize, 6);
  ctx.fillStyle = 'rgba(255, 242, 225, 0.08)';
  ctx.fill();

  // Column digit headers (0-9 or —)
  for (let col = 0; col < 10; col += 1) {
    const cx = cellsOriginX + col * (cellW + cellGap);
    const digit = config.colNumbers?.[col] ?? null;
    drawRoundedRect(ctx, cx, colDigitsY, cellW, digitHeaderSize, 6);
    ctx.fillStyle = digit !== null ? PALETTE.coral : 'rgba(255, 77, 77, 0.85)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(digit !== null ? String(digit) : '—', cx + cellW / 2, colDigitsY + digitHeaderSize / 2 + 1);
  }

  // Row digit headers (0-9 or —)
  for (let row = 0; row < 10; row += 1) {
    const ry = cellsOriginY + row * (cellH + cellGap);
    const digit = config.rowNumbers?.[row] ?? null;
    drawRoundedRect(ctx, cornerX, ry, digitHeaderSize, cellH, 6);
    ctx.fillStyle = digit !== null ? PALETTE.coral : 'rgba(255, 77, 77, 0.85)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(digit !== null ? String(digit) : '—', cornerX + digitHeaderSize / 2, ry + cellH / 2 + 1);
  }

  // Lookup map for squares
  const squareMap = new Map<string, SquareCell>();
  for (const sq of squares) {
    squareMap.set(`${sq.rowIndex}-${sq.colIndex}`, sq);
  }

  // Draw all 100 cells
  for (let row = 0; row < 10; row += 1) {
    for (let col = 0; col < 10; col += 1) {
      const sq = squareMap.get(`${row}-${col}`);
      const cellX = cellsOriginX + col * (cellW + cellGap);
      const cellY = cellsOriginY + row * (cellH + cellGap);
      const squareNum = getSquareNumber(row, col);
      const supporterName = sq?.supporterName?.trim() || '';
      const isClaimed = Boolean(supporterName);
      const winningQuarters = sq?.winningQuarters ?? [];
      const isWinner = winningQuarters.length > 0;

      drawRoundedRect(ctx, cellX, cellY, cellW, cellH, 5);
      if (isWinner) {
        ctx.fillStyle = PALETTE.cellWinner;
      } else if (isClaimed) {
        ctx.fillStyle = PALETTE.cellClaimed;
      } else {
        ctx.fillStyle = PALETTE.cellOpen;
      }
      ctx.fill();

      if (isWinner) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = PALETTE.gold;
        ctx.stroke();
      }

      if (isClaimed) {
        // Subtle 1-100 number in top-left corner
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.fillStyle = isWinner ? 'rgba(255, 198, 92, 0.85)' : 'rgba(97, 73, 120, 0.72)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(String(squareNum), cellX + 6, cellY + 5);

        // Supporter recorded name
        drawSupporterName(
          ctx,
          supporterName,
          cellX,
          cellY,
          cellW,
          cellH,
          isWinner ? PALETTE.cream : PALETTE.inkDark,
          isWinner
        );

        // Quarter win badge(s) at bottom of cell
        if (isWinner) {
          const badgeText = winningQuarters.join('·');
          ctx.font = '900 10.5px "Lato", Arial, sans-serif';
          const badgeW = Math.max(30, ctx.measureText(badgeText).width + 12);
          const badgeH = 16;
          const badgeX = cellX + (cellW - badgeW) / 2;
          const badgeY = cellY + cellH - badgeH - 4;
          drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 4);
          ctx.fillStyle = PALETTE.gold;
          ctx.fill();
          ctx.fillStyle = PALETTE.bgPurple;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);
        }
      } else {
        // Open square: centered crisp 1-100 number
        ctx.font = '700 19px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(53, 32, 104, 0.68)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(squareNum), cellX + cellW / 2, cellY + cellH / 2 + 1);
      }
    }
  }

  // 4. Payouts Row (below grid)
  const payoutsTop = cellsOriginY + exactCellsH + 26;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '900 18px "Lato", Arial, sans-serif';
  ctx.fillText('PAYOUTS', marginX, payoutsTop);

  const totalPayoutLabel =
    config.payoutMode === 'fixed'
      ? `${formatDollars(stats.prizePotCents)} TOTAL IN PAYOUTS`
      : `${config.potSplitPercent}% PRIZE POOL · ${formatDollars(stats.prizePotCents)} CURRENT`;
  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.creamSoft;
  ctx.font = '700 15px "Lato", Arial, sans-serif';
  ctx.fillText(totalPayoutLabel, marginX + contentWidth, payoutsTop + 2);

  const cardGap = 16;
  const cardW = (contentWidth - cardGap * 3) / 4;
  const cardH = 82;
  const cardY = payoutsTop + 28;

  const quarterLabels: Record<string, string> = {
    Q1: '1ST QUARTER',
    Q2: 'HALFTIME',
    Q3: '3RD QUARTER',
    Q4: 'FINAL SCORE',
  };

  quarters.slice(0, 4).forEach((q, idx) => {
    const cx = marginX + idx * (cardW + cardGap);
    drawRoundedRect(ctx, cx, cardY, cardW, cardH, 12);
    ctx.fillStyle = PALETTE.cardBg;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = PALETTE.cardBorder;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = PALETTE.creamSoft;
    ctx.font = '800 13px "Lato", Arial, sans-serif';
    ctx.fillText(quarterLabels[q.quarter] || q.label.toUpperCase(), cx + cardW / 2, cardY + 14);

    const amountText =
      config.payoutMode === 'percentage' && q.prizeCents === 0
        ? `${q.payoutPercent}%`
        : formatDollars(q.prizeCents);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '900 32px "Lato", Arial, sans-serif';
    ctx.fillText(amountText, cx + cardW / 2, cardY + 36);
  });

  // 5. Footer: Venmo info + compact QR Code
  const footerTop = cardY + cardH + 24;
  const footerH = CANVAS_HEIGHT - footerTop - 30; // ~198px

  drawRoundedRect(ctx, marginX, footerTop, contentWidth, footerH, 16);
  ctx.fillStyle = 'rgba(255, 242, 225, 0.06)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 242, 225, 0.16)';
  ctx.stroke();

  // Right side: Compact QR code card
  const qrBoxSize = 132;
  const qrCardW = qrBoxSize + 24;
  const qrCardH = footerH - 28;
  const qrCardX = marginX + contentWidth - qrCardW - 20;
  const qrCardY = footerTop + 14;

  drawRoundedRect(ctx, qrCardX, qrCardY, qrCardW, qrCardH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  const qrTargetUrl = config.venmoUrl?.trim() || `https://venmo.com/u/${config.venmoHandle.replace(/^@/, '')}`;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrTargetUrl, {
    width: qrBoxSize,
    margin: 1,
    color: {
      dark: HOTSHOTS_QR_COLOR,
      light: '#FFFFFF',
    },
  });

  const qrImgX = qrCardX + (qrCardW - qrBoxSize) / 2;
  const qrImgY = qrCardY + 8;
  ctx.drawImage(qrCanvas, qrImgX, qrImgY, qrBoxSize, qrBoxSize);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = PALETTE.bgPurple;
  ctx.font = '900 12px "Lato", Arial, sans-serif';
  ctx.fillText('SCAN FOR VENMO', qrCardX + qrCardW / 2, qrCardY + qrCardH - 8);

  // Left side of footer: Venmo handle, organizers, instructions, availability
  const infoX = marginX + 28;
  const infoMaxW = qrCardX - infoX - 28;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = PALETTE.gold;
  ctx.font = '800 14px "Lato", Arial, sans-serif';
  ctx.fillText('PAY FOR SQUARES VIA VENMO', infoX, footerTop + 20);

  ctx.fillStyle = PALETTE.cream;
  ctx.font = '900 36px "Lato", Arial, sans-serif';
  const venmoDisplay = config.venmoHandle?.trim() || 'Venmo';
  ctx.fillText(truncateToWidth(ctx, venmoDisplay, infoMaxW), infoX, footerTop + 40);

  const organizersText = formatOrganizerList(config.organizers);
  const detailsLine = organizersText
    ? `${formatDollars(config.squarePriceCents)} per square · Confirm availability with ${organizersText} before paying.`
    : `${formatDollars(config.squarePriceCents)} per square · Confirm square availability before paying.`;

  ctx.fillStyle = PALETTE.creamSoft;
  ctx.font = '600 17px "Lato", Arial, sans-serif';
  ctx.fillText(truncateToWidth(ctx, detailsLine, infoMaxW), infoX, footerTop + 92);

  // Status pill row at bottom of footer info
  const openCount = stats.squaresRemaining;
  const statusText =
    openCount === 0
      ? 'BOARD FULL · ALL 100 SQUARES CLAIMED'
      : `${openCount} OF 100 SQUARES OPEN · ${stats.squaresSold} CLAIMED`;

  ctx.font = '800 14px "JetBrains Mono", monospace';
  const pillW = Math.min(infoMaxW, ctx.measureText(statusText).width + 26);
  const pillH = 30;
  const pillY = footerTop + footerH - pillH - 22;

  drawRoundedRect(ctx, infoX, pillY, pillW, pillH, 8);
  ctx.fillStyle = openCount === 0 ? 'rgba(255, 198, 92, 0.22)' : 'rgba(255, 138, 0, 0.2)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = openCount === 0 ? PALETTE.gold : PALETTE.orange;
  ctx.stroke();

  ctx.fillStyle = PALETTE.gold;
  ctx.textBaseline = 'middle';
  ctx.fillText(statusText, infoX + 13, pillY + pillH / 2 + 1);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error('Failed to export board image as PNG.'));
      }
    }, 'image/png');
  });

  return {
    dataUrl,
    blob,
    filename: buildFilename(config.orgName),
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
  };
}
