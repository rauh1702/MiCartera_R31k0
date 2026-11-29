import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const worker = readFileSync(new URL("../yahoo-fundamentals.js", import.meta.url), "utf8");
const start = worker.indexOf("function researchEpoch(v)");
const end = worker.indexOf("\n\n\n/* Controles de coherencia contable", start);
assert.ok(start >= 0 && end > start, "No se localizaron las funciones de auditoría WARREN.");
const buildResearchAudit = new Function(worker.slice(start, end) + "; return buildResearchAudit;")();
const epoch = value => Date.parse(value + "T00:00:00Z") / 1000;

function annualFixture() {
  return {
    symbol: "TEST",
    fundamentals: {
      price: { currency: "USD" },
      annualIncome: [
        { startDate: epoch("2024-01-01"), endDate: epoch("2024-12-31"), totalRevenue: 1000, netIncome: 100 },
        { startDate: epoch("2025-01-01"), endDate: epoch("2025-12-31"), totalRevenue: 1200, netIncome: 140 }
      ],
      annualBalance: [
        { endDate: epoch("2025-12-31"), cash: 500, totalDebt: 200 }
      ],
      annualCashFlow: [
        { startDate: epoch("2025-01-01"), endDate: epoch("2025-12-31"), totalCashFromOperatingActivities: 250, freeCashFlow: 180 }
      ]
    },
    sec: {}
  };
}

test("annual statements are used when quarterly statements are absent", () => {
  const audit = buildResearchAudit(annualFixture());
  assert.equal(audit.periods.latestIncome.periodType, "annual");
  assert.equal(audit.periods.latestBalance.periodType, "annual");
  assert.equal(audit.calculations.cashFlowPeriods[0].periodType, "annual");
  assert.equal(audit.calculations.revenueYoY.periodType, "annual");
  assert.equal(Math.round(audit.calculations.revenueYoY.changePct), 20);
  assert.equal(audit.calculations.revenueQoQ, null);
  assert.equal(audit.warnings.some(w => ["balance_sheet_data_missing", "cash_flow_data_missing"].includes(w.code)), false);
});

test("quarterly statements take priority when both quarterly and annual data exist", () => {
  const fixture = annualFixture();
  fixture.fundamentals.quarterlyIncome = [
    { endDate: epoch("2024-09-30"), totalRevenue: 80 },
    { endDate: epoch("2025-09-30"), totalRevenue: 100 },
    { endDate: epoch("2025-12-31"), totalRevenue: 110 }
  ];
  fixture.fundamentals.quarterlyBalance = [
    { endDate: epoch("2025-12-31"), cash: 300, totalDebt: 100 }
  ];
  fixture.fundamentals.quarterlyCashFlow = [
    { startDate: epoch("2025-10-01"), endDate: epoch("2025-12-31"), totalCashFromOperatingActivities: 70, freeCashFlow: 55 }
  ];
  const audit = buildResearchAudit(fixture);
  assert.equal(audit.periods.latestIncome.periodType, "quarterly");
  assert.equal(audit.periods.latestBalance.periodType, "quarterly");
  assert.equal(audit.calculations.cashFlowPeriods[0].periodType, "quarter_like");
  assert.equal(audit.calculations.revenueYoY.periodType, "quarterly");
  assert.ok(audit.calculations.revenueQoQ);
});

test("annual cash flow is not treated as a six- or nine-month cumulative period", () => {
  const audit = buildResearchAudit(annualFixture());
  assert.equal(audit.calculations.cashFlowPeriods[0].periodType, "annual");
  assert.equal(audit.warnings.some(w => w.code === "cashflow_cumulative_period"), false);
});

test("large-context compaction preserves two research targets, annual statements and SEC evidence", () => {
  assert.match(worker, /minimalResearch=research\.slice\(0,2\)/);
  assert.match(worker, /annualBalance:\(x\.fundamentals\.annualBalance\|\|\[\]\)\.slice\(0,1\)/);
  assert.match(worker, /annualCashFlow:\(x\.fundamentals\.annualCashFlow\|\|\[\]\)\.slice\(0,1\)/);
  assert.match(worker, /requestAudit:x\.requestAudit\?/);
  assert.match(worker, /facts:Object\.fromEntries\(Object\.entries\(x\.sec\.facts\|\|\{\}\)/);
  assert.doesNotMatch(worker, /if\(contextJson\.length>11000\)\{/);
});
