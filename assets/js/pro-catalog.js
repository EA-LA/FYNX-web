/* Shared catalog for public pages and the authenticated workspace. */
(function(root){
  const catalog={
  "analytics": [
    "Journal intelligence",
    "Essential",
    "Find expectancy, profit factor and realized drawdown in your saved trades.",
    "/tools/journal-analytics"
  ],
  "risk": [
    "Position risk planner",
    "Essential",
    "Model position units, risk budget and reward from your own contract inputs.",
    "/tools/position-risk-planner"
  ],
  "scenarios": [
    "Scenario comparison",
    "Essential",
    "Compare four risk budgets side by side before choosing your exposure.",
    "/tools/scenario-comparison"
  ],
  "review": [
    "Trading process review",
    "Essential",
    "Use a five-point checklist and save the reasoning behind your decisions.",
    "/tools/trading-process-review"
  ],
  "export": [
    "Journal export",
    "Essential",
    "Download your dated Journal entries as a spreadsheet-ready CSV.",
    "/tools/journal-export"
  ],
  "watchlist": [
    "Research watchlists",
    "Essential",
    "Save symbols and research notes, then open symbol-specific news.",
    "/tools/research-watchlists"
  ],
  "portfolio": [
    "Portfolio stress test",
    "Plus",
    "See gross exposure, leverage and account impact under a parallel price shock.",
    "/tools/portfolio-stress-test"
  ],
  "simulation": [
    "Drawdown simulator",
    "Professional",
    "Explore 500 hypothetical equity paths from your win-rate and risk assumptions.",
    "/tools/drawdown-simulator"
  ]
};
  if(typeof module!=="undefined"&&module.exports)module.exports=catalog;
  else root.FynxProCatalog=catalog;
})(typeof window!=="undefined"?window:globalThis);
