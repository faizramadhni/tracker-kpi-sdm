import { deflateSync } from "node:zlib";
import { ReportModel, formatNumberId } from "./report-model";

// Minimal 5x7 bitmap font for crisp, dependency-free PNG chart labels
const FONT_5X7: Record<string, string[]> = {
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "00000", "01100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "%": ["11001", "11010", "00100", "00100", "01011", "10011", "00000"],
  "(": ["00110", "01000", "10000", "10000", "10000", "01000", "00110"],
  ")": ["01100", "00010", "00001", "00001", "00001", "00010", "01100"],
  "/": ["00001", "00010", "00100", "00100", "01000", "10000", "00000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  "<": ["00010", "00100", "01000", "10000", "01000", "00100", "00010"],
  ">": ["01000", "00100", "00010", "00001", "00010", "00100", "01000"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
};

class PngCanvas {
  width: number;
  height: number;
  buf: Uint8Array;

  constructor(width: number, height: number, bg: [number, number, number] = [255, 255, 255]) {
    this.width = width;
    this.height = height;
    this.buf = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      this.buf[i * 4] = bg[0];
      this.buf[i * 4 + 1] = bg[1];
      this.buf[i * 4 + 2] = bg[2];
      this.buf[i * 4 + 3] = 255;
    }
  }

  setPixel(x: number, y: number, rgb: [number, number, number]) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    const idx = (iy * this.width + ix) * 4;
    this.buf[idx] = rgb[0];
    this.buf[idx + 1] = rgb[1];
    this.buf[idx + 2] = rgb[2];
    this.buf[idx + 3] = 255;
  }

  fillRect(x: number, y: number, w: number, h: number, rgb: [number, number, number]) {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w));
    const y1 = Math.min(this.height, Math.round(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * this.width + px) * 4;
        this.buf[idx] = rgb[0];
        this.buf[idx + 1] = rgb[1];
        this.buf[idx + 2] = rgb[2];
        this.buf[idx + 3] = 255;
      }
    }
  }

  drawDashedVLine(x: number, y0: number, y1: number, rgb: [number, number, number], thickness = 2) {
    for (let y = y0; y <= y1; y++) {
      if (Math.floor((y - y0) / 6) % 2 === 0) {
        for (let t = 0; t < thickness; t++) {
          this.setPixel(x + t, y, rgb);
        }
      }
    }
  }

  drawText(
    text: string,
    x: number,
    y: number,
    rgb: [number, number, number],
    scale = 2
  ) {
    const upper = text.toUpperCase();
    let cx = Math.round(x);
    for (const ch of upper) {
      const glyph = FONT_5X7[ch] || FONT_5X7[" "];
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if (glyph[r][c] === "1") {
            this.fillRect(cx + c * scale, y + r * scale, scale, scale, rgb);
          }
        }
      }
      cx += 6 * scale;
    }
  }

  toPngBuffer(): Buffer {
    const raw = Buffer.alloc(this.height * (1 + this.width * 4));
    for (let y = 0; y < this.height; y++) {
      const rowStart = y * (1 + this.width * 4);
      raw[rowStart] = 0; // filter none
      raw.set(
        this.buf.subarray(y * this.width * 4, (y + 1) * this.width * 4),
        rowStart + 1
      );
    }
    const compressed = deflateSync(raw, { level: 6 });

    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
    const crc32 = (b: Buffer) => {
      let c = 0xffffffff;
      for (let i = 0; i < b.length; i++) {
        c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
      }
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const t = Buffer.from(type, "ascii");
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
      return Buffer.concat([len, t, data, crcBuf]);
    };

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", compressed),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }
}

export interface GeneratedReportCharts {
  dimensionBarChartPng: Buffer | null;
  dimensionBarAltText: string;
  histogramChartPng: Buffer | null;
  histogramAltText: string;
}

export function generateReportCharts(model: ReportModel): GeneratedReportCharts {
  const dims = model.section4.dimensions.filter((d) => !d.suppressed && d.satisfiedPct !== null);
  let dimensionBarChartPng: Buffer | null = null;
  if (dims.length > 0) {
    const w = 1000;
    const rowH = 56;
    const topPad = 70;
    const bottomPad = 55;
    const h = topPad + dims.length * rowH + bottomPad;
    const canvas = new PngCanvas(w, h, [252, 252, 253]);

    // Border & Title
    canvas.fillRect(0, 0, w, 44, [27, 54, 93]);
    canvas.drawText(
      `PERSEN PUAS PER DIMENSI (TARGET ${model.parameters.satisfactionThresholdPct}%)`,
      20,
      15,
      [255, 255, 255],
      2
    );

    const chartLeft = 290;
    const chartRight = 830;
    const chartW = chartRight - chartLeft;

    // Gridlines 0%, 20%, 40%, 60%, 80%, 100%
    for (const tick of [0, 20, 40, 60, 80, 100]) {
      const gx = chartLeft + (tick / 100) * chartW;
      canvas.fillRect(gx, topPad - 8, 1, dims.length * rowH + 8, [222, 226, 232]);
      canvas.drawText(`${tick}%`, gx - 14, topPad + dims.length * rowH + 10, [90, 98, 110], 2);
    }

    // Bars
    dims.forEach((d, idx) => {
      const y = topPad + idx * rowH + 10;
      const pct = Math.max(0, Math.min(100, d.satisfiedPct ?? 0));
      const barW = (pct / 100) * chartW;
      const barColor: [number, number, number] =
        pct >= model.parameters.satisfactionThresholdPct
          ? [34, 120, 74]
          : pct >= 60
          ? [185, 133, 53]
          : [178, 52, 52];

      // Bungkus label dimensi menjadi maksimal 2 baris agar tidak terpotong
      const words = d.dimension.split(" ");
      let line1 = "";
      let line2 = "";
      for (const w of words) {
        if ((line1 + " " + w).trim().length <= 21) {
          line1 = (line1 + " " + w).trim();
        } else {
          line2 = (line2 + " " + w).trim();
        }
      }
      if (line2.length > 21) line2 = line2.slice(0, 20) + ".";
      if (line2) {
        canvas.drawText(line1, 18, y + 1, [35, 42, 52], 2);
        canvas.drawText(line2, 18, y + 17, [35, 42, 52], 2);
      } else {
        canvas.drawText(line1, 18, y + 8, [35, 42, 52], 2);
      }
      canvas.fillRect(chartLeft, y, chartW, 28, [238, 241, 246]);
      canvas.fillRect(chartLeft, y, barW, 28, barColor);
      canvas.drawText(
        `${formatNumberId(pct, 1)}% (N=${d.n})`,
        chartRight + 14,
        y + 8,
        [30, 36, 46],
        2
      );
    });

    // Target line
    const targetX = chartLeft + (model.parameters.satisfactionThresholdPct / 100) * chartW;
    canvas.drawDashedVLine(targetX, topPad - 10, topPad + dims.length * rowH + 4, [178, 52, 52], 3);
    canvas.drawText(
      `TARGET ${model.parameters.satisfactionThresholdPct}%`,
      targetX - 45,
      topPad - 22,
      [178, 52, 52],
      2
    );

    dimensionBarChartPng = canvas.toPngBuffer();
  }

  let histogramChartPng: Buffer | null = null;
  const bins = model.section4.histogram;
  if (bins.length > 0) {
    const w = 1000;
    const h = 380;
    const canvas = new PngCanvas(w, h, [252, 252, 253]);
    canvas.fillRect(0, 0, w, 44, [27, 54, 93]);
    canvas.drawText("HISTOGRAM SEBARAN CSI RESPONDEN", 20, 15, [255, 255, 255], 2);

    const exact = model.section4.exactThresholdCount;
    if (exact !== null) {
      canvas.drawText(
        `TEPAT DI AMBANG 80,0: N=${exact}`,
        610,
        15,
        [255, 232, 160],
        2
      );
    }

    const maxCount = Math.max(1, ...bins.map((b) => b.count));
    const plotLeft = 60;
    const plotRight = 960;
    const plotTop = 80;
    const plotBottom = 310;
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;

    canvas.fillRect(plotLeft, plotBottom, plotW, 2, [140, 148, 160]);
    const slotW = plotW / bins.length;
    const barW = Math.max(18, slotW * 0.65);

    bins.forEach((b, idx) => {
      const barH = (b.count / maxCount) * plotH;
      const bx = plotLeft + idx * slotW + (slotW - barW) / 2;
      const by = plotBottom - barH;
      const color: [number, number, number] = b.isThresholdBin
        ? [34, 120, 74]
        : b.min >= 80
        ? [42, 92, 148]
        : [125, 138, 156];
      canvas.fillRect(bx, by, barW, barH, color);
      canvas.drawText(String(b.count), bx + barW / 2 - 12, Math.max(plotTop - 18, by - 20), [30, 36, 46], 2);
      canvas.drawText(b.label, bx, plotBottom + 12, [60, 68, 78], 2);
    });

    histogramChartPng = canvas.toPngBuffer();
  }

  return {
    dimensionBarChartPng,
    dimensionBarAltText:
      dims.length > 0
        ? `Grafik batang persentase puas per dimensi (${dims
            .map((d) => `${d.dimension}: ${formatNumberId(d.satisfiedPct, 1)}% (N=${d.n})`)
            .join("; ")}).`
        : "Grafik batang dimensi belum tersedia.",
    histogramChartPng,
    histogramAltText:
      bins.length > 0
        ? `Histogram sebaran CSI (${bins.map((b) => `${b.label}: ${b.count}`).join("; ")})${
            model.section4.exactThresholdCount !== null
              ? `, tepat di ambang 80,0 sebanyak ${model.section4.exactThresholdCount} responden.`
              : "."
          }`
        : "Histogram sebaran CSI belum tersedia.",
  };
}
