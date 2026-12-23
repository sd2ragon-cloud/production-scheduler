// CTP 판 출력 순서 → 엑셀(.xlsx). 완료된 작업도 빠짐없이 넣고 '판 출력' 열에 완료/미완료를 표기한다.

export interface PlateExcelRow {
  date: string;          // 작업 시작 날짜 ("12/24 (목)" / "일정 미정")
  need: string;          // 판 필요 시각 HH:MM
  start: string;         // 작업 시작 시각 HH:MM
  line: string;
  machine: string;
  product: string;
  part: string;
  quantity: number | null;
  notes: string;
  done: boolean;
  doneAt: string;        // 완료 시각 "MM/DD HH:MM"
  doneBy: string;
}

const HEADERS = ["날짜", "판 필요", "작업 시작", "공정", "설비", "제품명", "구성", "수량", "비고", "판 출력", "완료 시각", "완료자"];
const WIDTHS = [12, 9, 10, 7, 11, 38, 22, 10, 18, 10, 13, 15];
const CENTER_COLS = new Set([1, 2, 3, 4, 5, 10, 11, 12]);
const DONE_COL = 10;

export async function buildPlateWorkbook(rows: PlateExcelRow[], subtitle: string): Promise<ArrayBuffer> {
  const xlmod = await import("exceljs");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ExcelJS: any = (xlmod as any).default ?? xlmod;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("CTP 판 출력 순서", { views: [{ state: "frozen", ySplit: 4 }] });
  ws.columns = WIDTHS.map((width) => ({ width }));
  ws.pageSetup = {
    orientation: "landscape", paperSize: 9,
    fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    printTitlesRow: "4:4",
  };

  const thin = { style: "thin", color: { argb: "FFBFBFBF" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = (argb: string) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const doneCount = rows.filter((r) => r.done).length;

  ws.mergeCells(1, 1, 1, HEADERS.length);
  ws.getCell(1, 1).value = "CTP 판 출력 순서";
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, HEADERS.length);
  ws.getCell(2, 1).value = subtitle;
  ws.getCell(2, 1).font = { size: 10, color: { argb: "FF595959" } };
  ws.mergeCells(3, 1, 3, HEADERS.length);
  ws.getCell(3, 1).value = `전체 ${rows.length}건 · 완료 ${doneCount}건 · 미완료 ${rows.length - doneCount}건`;
  ws.getCell(3, 1).font = { bold: true, size: 10 };

  HEADERS.forEach((h, i) => {
    const c = ws.getCell(4, i + 1);
    c.value = h;
    c.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    c.fill = fill("FF1F2937");
    c.border = box;
    c.alignment = { vertical: "middle", horizontal: "center" };
  });

  rows.forEach((r, idx) => {
    const n = idx + 5;
    const values = [
      r.date, r.need, r.start, r.line, r.machine, r.product, r.part, r.quantity, r.notes,
      r.done ? "완료" : "미완료", r.doneAt, r.doneBy,
    ];
    values.forEach((v, i) => {
      const col = i + 1;
      const c = ws.getCell(n, col);
      c.value = v;
      c.border = box;
      c.font = { size: 10 };
      c.alignment = { vertical: "middle", horizontal: CENTER_COLS.has(col) ? "center" : col === 8 ? "right" : "left", wrapText: col === 6 || col === 7 || col === 9 };
      if (col === 8) c.numFmt = "#,##0";
      if (r.done) c.fill = fill("FFF2F2F2");
    });
    const d = ws.getCell(n, DONE_COL);
    d.font = { size: 10, bold: true, color: { argb: r.done ? "FF166534" : "FFB91C1C" } };
    if (r.done) d.fill = fill("FFDCFCE7");
  });

  // 완료/미완료만 골라 볼 수 있게 자동 필터
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rows.length, column: HEADERS.length } };
  return wb.xlsx.writeBuffer();
}
