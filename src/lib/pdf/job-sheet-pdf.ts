import { jsPDF } from "jspdf";
import { groupJobSheetItemsByProduct } from "@/lib/utils/stock";
import type { JobSheetRecord } from "@/types/database";

const PAGE_WIDTH = 210; // A4 portrait mm
const PAGE_HEIGHT = 297;
const MARGIN_X = 18;
const MARGIN_TOP = 20;
const MARGIN_BOTTOM = 18;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 174mm

const COL_SIZE_W = 44;
const COL_COLOR_W = 86;
const COL_QTY_W = CONTENT_WIDTH - COL_SIZE_W - COL_COLOR_W; // 44mm

export function buildJobSheetPdf(jobSheet: JobSheetRecord): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const sections = groupJobSheetItemsByProduct(jobSheet.items ?? []);
  const pageBottom = PAGE_HEIGHT - MARGIN_BOTTOM;
  let y = MARGIN_TOP;

  const drawMainHeader = (isContinuation = false) => {
    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(19);
    doc.text("YESMYN", PAGE_WIDTH / 2, y, { align: "center" });
    y += 8;

    doc.setFontSize(11);
    doc.text(
      `JOB SHEET | NO. ${jobSheet.job_sheet_number}${isContinuation ? " (CONT.)" : ""}`,
      PAGE_WIDTH / 2,
      y,
      { align: "center" }
    );
    y += 10;
  };

  const drawTableHeader = () => {
    const rowH = 8.5;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.35);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);

    doc.rect(MARGIN_X, y, COL_SIZE_W, rowH);
    doc.rect(MARGIN_X + COL_SIZE_W, y, COL_COLOR_W, rowH);
    doc.rect(MARGIN_X + COL_SIZE_W + COL_COLOR_W, y, COL_QTY_W, rowH);

    doc.text("SIZE", MARGIN_X + COL_SIZE_W / 2, y + 5.7, { align: "center" });
    doc.text("COLOR", MARGIN_X + COL_SIZE_W + COL_COLOR_W / 2, y + 5.7, {
      align: "center",
    });
    doc.text(
      "QTY",
      MARGIN_X + COL_SIZE_W + COL_COLOR_W + COL_QTY_W / 2,
      y + 5.7,
      { align: "center" }
    );
    y += rowH;
  };

  const startNewPage = () => {
    doc.addPage();
    y = MARGIN_TOP;
    drawMainHeader(true);
  };

  drawMainHeader(false);

  for (const sec of sections) {
    const sectionHeaderText = `${sec.product_name.toUpperCase()} | STYLE: ${sec.style_code}`;
    // Ensure heading + table header + at least 1 row fit on current page
    const minBlockHeight = 6 + 8.5 + 8 + 7;
    if (y + minBlockHeight > pageBottom) {
      startNewPage();
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(sectionHeaderText, MARGIN_X, y);
    y += 3;

    drawTableHeader();

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);

    for (const row of sec.rows) {
      const rowH = 8;
      if (y + rowH > pageBottom - 8) {
        startNewPage();
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.text(`${sectionHeaderText} (CONT.)`, MARGIN_X, y);
        y += 3;
        drawTableHeader();
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
      }

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.rect(MARGIN_X, y, COL_SIZE_W, rowH);
      doc.rect(MARGIN_X + COL_SIZE_W, y, COL_COLOR_W, rowH);
      doc.rect(MARGIN_X + COL_SIZE_W + COL_COLOR_W, y, COL_QTY_W, rowH);

      doc.text(row.size, MARGIN_X + COL_SIZE_W / 2, y + 5.4, { align: "center" });
      doc.text(row.colour, MARGIN_X + COL_SIZE_W + COL_COLOR_W / 2, y + 5.4, {
        align: "center",
        maxWidth: COL_COLOR_W - 4,
      });
      doc.text(
        String(row.quantity),
        MARGIN_X + COL_SIZE_W + COL_COLOR_W + COL_QTY_W / 2,
        y + 5.4,
        { align: "center" }
      );
      y += rowH;
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(
      `${sec.product_name.toUpperCase()} TOTAL: ${sec.total_qty} PCS`,
      MARGIN_X,
      y + 4.5
    );
    y += 11;
  }

  // Ensure Total Production + Signature footer fits cleanly together
  const footerHeight = 46;
  if (y + footerHeight > pageBottom) {
    startNewPage();
  }

  // Total Production Box
  const totalBoxH = 11.5;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.4);
  doc.rect(MARGIN_X, y, CONTENT_WIDTH, totalBoxH);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("TOTAL PRODUCTION", MARGIN_X + CONTENT_WIDTH * 0.34, y + 7.4, {
    align: "center",
  });
  doc.text(
    `${jobSheet.total_quantity} PCS`,
    MARGIN_X + CONTENT_WIDTH * 0.82,
    y + 7.4,
    { align: "center" }
  );
  y += totalBoxH + 14;

  // Signature lines
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const col1X = MARGIN_X + 4;
  const col2X = MARGIN_X + CONTENT_WIDTH * 0.52;

  const prepVal = jobSheet.prepared_by?.trim();
  const dateVal = jobSheet.generated_date?.trim();
  const chkVal = jobSheet.checked_by?.trim();
  const appVal = jobSheet.approved_by?.trim();

  doc.text("PREPARED BY: ______________________", col1X, y);
  if (prepVal) {
    doc.text(prepVal, col1X + 26, y - 1);
  }
  doc.text("DATE: ______________________", col2X, y);
  if (dateVal) {
    doc.text(dateVal, col2X + 14, y - 1);
  }

  y += 11;
  doc.text("CHECKED BY: ______________________", col1X, y);
  if (chkVal) {
    doc.text(chkVal, col1X + 25, y - 1);
  }
  doc.text("APPROVED BY: ______________________", col2X, y);
  if (appVal) {
    doc.text(appVal, col2X + 27, y - 1);
  }

  y += 11;
  doc.setFontSize(8.5);
  doc.text("YESMYN", MARGIN_X, y);

  return doc;
}

export function downloadJobSheetPdf(jobSheet: JobSheetRecord) {
  const doc = buildJobSheetPdf(jobSheet);
  doc.save(`${jobSheet.job_sheet_number}.pdf`);
}
