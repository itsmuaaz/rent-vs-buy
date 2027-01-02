# UK Property Strategy Simulator 🇬🇧

> **Current Status:** Active Development. See [Roadmap & Tracks](./conductor/tracks.md).

A professional-grade **Rent vs. Buy calculator** designed for the UK market. Unlike simple mortgage calculators, this tool simulates **40-year wealth projections** considering complex tax rules, inflation, and opportunity costs.

## 🌍 For Users

**👉 Try the Live App:** [https://itsmuaaz.github.io/rent-vs-buy/](https://itsmuaaz.github.io/rent-vs-buy/)

### Why this tool?
Most calculators just compare "Mortgage vs Rent". This tool goes deeper, modeling your entire financial life over 40 years to answer: * "Am I better off buying a home, or renting and investing the difference in the S&P 500?"*

### Key Features
*   **Multi-Strategy Comparison:** Compare 6 different financial paths simultaneously:
    *   Rent & Invest
    *   Buy Home
    *   Buy Home + Lodger (Tax-free income)
    *   Buy-to-Let (Personal Name)
    *   Buy-to-Let (Limited Company)
    *   Home + Buy-to-Let Combo
*   **Transparency Mode (Audit):** Click the "Audit" button to see exactly how your numbers were calculated (Stamp Duty, Amortization, Tax) with step-by-step proofs.
*   **True Valuation Modes:** Toggle between **Gross Equity** (Paper Wealth) and **Liquid Cash** (What you'd actually have if you sold everything today, after paying all taxes and fees).
*   **Advanced UK Tax Engine (2026/27 & 2027/28):** Accurately models:
    *   England & Northern Ireland Stamp Duty Land Tax (SDLT), including FTB relief and the 5% additional/company surcharge.
    *   Toggle between current **2026/27** rates (20%/40%/45% property income, 20% Section 24 relief) and **2027/28** Budget 2026 rates (24%/44%/49% property income, 24% Section 24 relief).
    *   Unified Capital Gains Tax (18%/24%, £3,000 allowance) with BTL SDLT included in acquisition cost basis, plus 2026/27 Dividend Tax (10.75%/35.75%/39.35%).
    *   UK marginal Corporation Tax for Ltd Companies (19% up to £50k, 26.5% marginal relief £50k–£250k, 25% above £250k).
*   **Real-World Cashflow & Growth:** Optional annual budget/wage growth (defaults to 3% matching rent inflation), exact effective APY stock compounding, and explicit warnings if a strategy runs out of liquid cash to cover monthly costs.
*   **Stress Testing:** One-click simulation of market crashes (Stock Market -30% or Property Market -15%) to see if your strategy survives a recession.
*   **Strategy Scout (Guided Setup):** Optional 4-step wizard that sets up your baseline, main home, lodger, Buy-to-Let wrapper comparison, and market assumptions in plain English.
*   **Scenario Snapshots:** Save a baseline snapshot and overlay a dashed comparison line on the wealth chart with a live delta readout as you adjust inputs.
*   **Mobile-First Tabs:** Switch between Results and Inputs with a single tap on narrow screens, with a sticky verdict bar while editing inputs.

---

## 💻 For Developers

### Tech Stack
*   **Core Logic:** Pure JavaScript (`engine.js`). No DOM dependencies. 100% unit-tested.
*   **Audit Layer:** `audit.js` provides the Logic Dictionary for transparency.
*   **UI Framework:** [Alpine.js](https://alpinejs.dev/) for reactive state management.
*   **Styling:** [TailwindCSS](https://tailwindcss.com/) (CDN for zero-build setup).
*   **Visualization:** [Chart.js](https://www.chartjs.org/).
*   **Testing & CI:** [Jest](https://jestjs.io/) for logic verification, [HTMLHint](https://htmlhint.com/), JS syntax checks across all scripts, [Husky](https://typicode.github.io/husky/) pre-commit hooks, and GitHub Actions CI.
*   **Type Safety:** TypeScript (JSDoc) + `npm run typecheck`.

### Architecture
The project follows a strict **"Engine vs. Dashboard"** separation of concerns:
1.  **`engine.js`**: The source of truth. Contains all financial formulas and simulation loops. It is stateless and platform-agnostic (runs in Browser and Node.js).
2.  **`app.js`**: The controller. Connects the UI inputs to the Engine and handles Chart.js updates.
3.  **`index.html`**: The view.

### Local Development
1.  Clone the repository.
2.  Run `npm install` to setup testing tools.
3.  Open `index.html` in your browser (no build step required).
4.  Run `npm test` before committing to ensure calculation integrity.
5.  Run `npm run typecheck` to verify JSDoc types.

---

## 📱 Did you know?

**This entire project was developed on Android using Termux.** 
It serves as a demonstration of what's possible with a powerful terminal environment on mobile.

If you are interested in turning your Android device into a development machine, check out my other project:
👉 **[termux-bootstrap](https://github.com/itsmuaaz/termux-bootstrap)**