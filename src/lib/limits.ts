// 行数、单元格数和图片 PDF 图表数分开限制：行少但列多，和行多但列少，成本完全不同。
export const MAX_ROWS = 100_000;
export const MAX_CELLS = 3_000_000;
// 20k × 114 列实测导入约 10–12 秒，图片 PDF 超过 3 分钟；超过 30 个图表时先预览，再由用户决定是否继续。
export const MAX_PDF_CHARTS = 30;

// 允许表头上方最多 5 行标题/说明；CSV 和 Excel 各自留一点表头余量。
export const MAX_CSV_RECORDS = MAX_ROWS + 6;
export const MAX_SHEET_ROWS = MAX_ROWS + 7;
