const AuditLogic = {};

const getEngine = () => {
    if (typeof Engine !== 'undefined') return Engine;
    if (typeof window !== 'undefined' && window.Engine) return window.Engine;
    if (typeof require === 'function') return require('./engine');
    throw new Error('Engine is not loaded');
};

const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fmt = {
    money: (v) => {
        const num = Math.round(Number(v) || 0) || 0;
        const abs = Math.abs(num).toLocaleString(undefined, {minimumFractionDigits: 0, maximumFractionDigits: 0});
        return num < 0 ? `-£${abs}` : `£${abs}`;
    },
    moneyPrecise: (v) => {
        const raw = Number(v) || 0;
        const rounded = Math.round(raw * 100) / 100 || 0;
        const abs = Math.abs(rounded).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2});
        return rounded < 0 ? `-£${abs}` : `£${abs}`;
    },
    pct: (v) => `${(Number(v) || 0).toFixed(2)}%`,
    bold: (t) => `<span class="font-bold text-slate-900">${escapeHtml(t)}</span>`,
    code: (t) => `<code class="bg-gray-100 px-1 py-0.5 rounded text-indigo-700 text-xs font-mono border border-gray-200">${escapeHtml(t)}</code>`
};

AuditLogic.dictionary = [
    // --- CATEGORY: STRATEGIES (THE "BLACK BOX" REVEALED) ---
    {
        id: 'strat_rent',
        category: 'Strategies',
        title: 'Strategy A: Rent & Invest Logic',
        formula: 'Investable Surplus = Total Budget - Rent',
        description: 'How we calculate wealth for a Renter. We assume you start with a shared monthly budget (growing annually by Budget Growth %) and invest 100% of the difference.',
        explain: (state) => {
            const P = state.personal;
            const rent = Number(P.rent.current) || 0;
            const savings = Number(P.monthlySavings) || 0;
            const totalBudget = rent + savings;
            const eng = getEngine();
            const taxYear = (state.settings && state.settings.taxYear) || '2026/27';
            const cfg = eng.getTaxConfig(taxYear);
            const rentInf = Number(P.rent.inflation) || 0;
            const budgetGrowth = eng.getBudgetGrowthPct(P);
            
            // Simulation Logic
            const surplus = totalBudget - rent;
            
            return (
                `<div class="space-y-3">
                    <div>
                        <div class="text-xs font-bold text-slate-500 uppercase">Month 1 Cash Flow</div>
                        <ul class="mt-1 space-y-1 text-sm">
                            <li>Total Budget: ${fmt.money(totalBudget)} <span class="text-xs text-gray-400">(Rent + Savings)</span></li>
                            <li>Less Rent: <span class="text-red-600">-${fmt.money(rent)}</span></li>
                            <li class="pt-1 border-t border-gray-200 font-bold text-green-700">
                                = Investable Surplus: ${fmt.money(surplus)}
                            </li>
                        </ul>
                    </div>
                    
                    <div class="p-3 bg-blue-50 rounded border border-blue-100 text-sm">
                        <div class="font-bold text-blue-800 mb-1">Where does this ${fmt.money(surplus)} go?</div>
                        <p>It is added to your <strong>Stock Portfolio</strong>.</p>
                        <p class="mt-1 text-xs">
                            Rules: First £${Math.round(cfg.isaAnnualLimit / 12).toLocaleString()}/mo (£${cfg.isaAnnualLimit.toLocaleString()}/yr) fills your <strong>ISA</strong> (Tax Free). 
                            Any excess goes to a <strong>GIA</strong> (General Investment Account), subject to Tax.
                        </p>
                    </div>

                    <div class="text-xs text-gray-500">
                        *Rent increases annually by ${fmt.bold(rentInf + '%')} and your monthly budget grows by ${fmt.bold(budgetGrowth + '%')} per year.
                    </div>
                </div>
            `
            );
        }
    },
    {
        id: 'strat_buy',
        category: 'Strategies',
        title: 'Strategy B: Buy Home Logic',
        formula: 'Wealth = Home Equity + Stock Portfolio',
        description: 'Buying builds wealth through two engines: paying down debt (forced savings) and asset appreciation (growth).',
        explain: (state) => {
            const H = state.home;
            if (!H.active) return "Home Buying is disabled in your current settings.";
            
            const eng = getEngine();
            const debt = H.price * (1 - H.depositPct/100);
            const homeVal = H.renoCost > 0 ? (H.postWorkValue || H.price + H.renoCost) : H.price;
            
            // Calculate repayment via Engine (handles 0% interest and overpayments safely)
            const scheduledPayment = eng.calculateMortgage(debt, H.rate, H.term);
            const step = eng.calculateMortgageStep(debt, H.rate, scheduledPayment, Math.max(0, Number(H.overpayment) || 0));
            const interest = step.interest;
            const principal = step.principal;
            const totalMortgagePaid = step.totalPaid;
            
            const maint = (homeVal * H.repairRate/100 / 12) + (H.serviceCharge / 12);
            const totalCost = totalMortgagePaid + maint;
            
            const P = state.personal;
            const totalBudget = P.rent.current + P.monthlySavings;
            const surplus = totalBudget - totalCost;
            const overpayRow = step.extra > 0
                ? `<div class="text-indigo-600 pl-2">↳ Overpayment (Extra Equity):</div><div class="text-indigo-600">+${fmt.moneyPrecise(step.extra)}</div>`
                : '';
            const cashFlowOverpay = step.extra > 0
                ? `<li>Less Overpayment: -${fmt.money(step.extra)}</li>`
                : '';

            return (
                `<div class="space-y-4">
                    <div>
                        <div class="text-xs font-bold text-slate-500 uppercase">Month 1 Mortgage Breakdown</div>
                        <div class="grid grid-cols-2 gap-2 text-sm mt-1">
                            <div>Total Payment:</div><div class="font-bold">${fmt.moneyPrecise(totalMortgagePaid)}</div>
                            <div class="text-red-600 pl-2">↳ Interest (Cost):</div><div class="text-red-600">-${fmt.moneyPrecise(interest)}</div>
                            <div class="text-green-600 pl-2">↳ Principal (Equity):</div><div class="text-green-600">+${fmt.moneyPrecise(principal)}</div>
                            ${overpayRow}
                        </div>
                        <div class="mt-2 text-xs bg-green-50 text-green-800 p-2 rounded">
                            Only the <strong>Principal</strong> increases your Net Worth. The Interest is "Dead Money" (like Rent).
                        </div>
                    </div>

                    <div>
                        <div class="text-xs font-bold text-slate-500 uppercase">Month 1 Cash Flow</div>
                        <ul class="mt-1 space-y-1 text-sm">
                            <li>Total Budget: ${fmt.money(totalBudget)}</li>
                            <li>Less Mortgage: -${fmt.money(totalMortgagePaid - step.extra)}</li>
                            ${cashFlowOverpay}
                            <li>Less Maintenance/Fees: -${fmt.money(maint)}</li>
                            <li class="pt-1 border-t border-gray-200 font-bold ${surplus >= 0 ? 'text-green-700' : 'text-red-600'}">
                                = Surplus to Invest: ${fmt.money(surplus)}
                            </li>
                        </ul>
                    </div>
                </div>
            `
            );
        }
    },
    {
        id: 'strat_btl',
        category: 'Strategies',
        title: 'Strategy D/E: Buy-to-Let Logic',
        formula: 'Profit = Rent - Mortgage - Maint - Tax',
        description: 'Investment property mathematics. The key difference is taxation: Limited Companies pay Corporation Tax, while Personal owners face Section 24 restrictions.',
        explain: (state) => {
            const B = state.btl;
            if (!B.active) return "Buy-to-Let is disabled in your current settings.";
            if (!B.wrappers || (!B.wrappers.company && !B.wrappers.personal)) {
                return "No Buy-to-Let ownership wrapper is selected in your current settings.";
            }
            
            const P = state.personal;
            const eng = getEngine();
            const taxYear = (state.settings && state.settings.taxYear) || '2026/27';
            const cfg = eng.getTaxConfig(taxYear);
            const rates = eng.getTaxRates(P.taxBand, taxYear);
            
            // Logic Branching: Company vs Personal
            // If both wrappers are active, show Company (Strat D) as the comparison point.
            const isCompany = Boolean(B.wrappers.company);
            const mode = isCompany ? 'Limited Company' : 'Personal Name';
            const rate = isCompany ? B.rateCompany : B.ratePersonal;
            
            const debt = B.price * (1 - B.depositPct/100);
            const monthlyRate = rate / 100 / 12;
            
            // Mortgage Calculation (Interest Only support; handles 0% interest and overpayments safely via Engine)
            const isInterestOnly = B.mortgageType === 'interestOnly';
            const scheduledPayment = isInterestOnly ? debt * monthlyRate : eng.calculateMortgage(debt, rate, B.term);
            const step = eng.calculateMortgageStep(debt, rate, scheduledPayment, Math.max(0, Number(B.overpayment) || 0));
            const interest = step.interest;
            const mortgagePayment = step.totalPaid;
            
            const rentIncome = (B.price * B.rentYield/100) / 12;
            const maint = (B.price * B.repairRate/100 / 12) + (B.serviceCharge / 12);
            
            // Tax Calculation
            let tax = 0;
            let taxExplainer = '';
            
            if (isCompany) {
                // Corp Tax (HMRC marginal relief bands: 19% <= £50k, 26.5% marginal £50k-£250k, 25% >= £250k)
                const profit = rentIncome - interest - maint;
                tax = profit > 0 ? eng.calculateCorpTax(profit * 12, taxYear) / 12 : 0;
                const effPct = profit > 0 ? ((tax / profit) * 100).toFixed(1) : '0.0';
                taxExplainer = `
                    <div class="text-xs bg-slate-50 p-2 rounded border border-slate-200 mt-1">
                        <strong>Corporation Tax (effective ${escapeHtml(effPct)}%, 19% up to £50k, 26.5% marginal £50k–£250k, 25% above £250k):</strong><br>
                        Rent (${fmt.money(rentIncome)}) - Interest (${fmt.money(interest)}) - Maint (${fmt.money(maint)}) = Profit (${fmt.money(profit)})<br>
                        Tax = ${fmt.money(tax)}
                    </div>`;
            } else {
                // Section 24 (Personal) — ITTOIA 2005 s.274AA caps relief at positive property profit
                const taxableProfit = Math.max(0, rentIncome - maint);
                const propRatePct = Math.round(rates.propertyIncome * 100);
                const reliefRatePct = Math.round(rates.section24Relief * 100);
                const taxLiability = taxableProfit * rates.propertyIncome;
                const relievableInterest = Math.min(interest, taxableProfit);
                const relief = relievableInterest * rates.section24Relief;
                tax = Math.max(0, taxLiability - relief);
                const capNote = interest > taxableProfit
                    ? `<div class="text-[11px] text-amber-700 mt-1">*Finance cost credit capped at property profit (${fmt.money(taxableProfit)}) per HMRC s.274AA.</div>`
                    : '';
                
                taxExplainer = `
                    <div class="text-xs bg-slate-50 p-2 rounded border border-slate-200 mt-1">
                        <strong>Section 24 Calculation (${escapeHtml(cfg.taxYear)}):</strong><br>
                        1. Tax on Revenue: max(0, ${fmt.money(rentIncome)} - ${fmt.money(maint)}) × ${propRatePct}% = ${fmt.money(taxLiability)}<br>
                        2. Finance Credit: ${fmt.money(relievableInterest)} × ${reliefRatePct}% = ${fmt.money(relief)}<br>
                        3. Net Tax = ${fmt.money(tax)}${capNote}
                    </div>`;
            }
            
            const cashFlow = rentIncome - mortgagePayment - maint - tax;
            const overpayNote = step.extra > 0 ? `, +${fmt.moneyPrecise(step.extra)} Overpay` : '';

            return (
                `<div class="space-y-4">
                    <div class="flex items-center gap-2 mb-2">
                        <span class="text-xs font-bold text-white bg-purple-600 px-2 py-1 rounded uppercase tracking-wide">${mode}</span>
                        <span class="text-xs font-bold text-purple-700 bg-purple-100 px-2 py-1 rounded border border-purple-200">${isInterestOnly ? 'Interest Only' : 'Repayment'}</span>
                    </div>

                    <div>
                        <div class="text-xs font-bold text-slate-500 uppercase">Month 1 P&L</div>
                        <ul class="mt-1 space-y-1 text-sm">
                            <li class="font-bold text-green-700">Gross Rent: +${fmt.moneyPrecise(rentIncome)}</li>
                            <li>Mortgage: -${fmt.moneyPrecise(mortgagePayment)} <span class="text-xs text-gray-400">(${isInterestOnly ? 'Int Only' : 'Inc. Capital'}${overpayNote})</span></li>
                            <li>Maintenance: -${fmt.moneyPrecise(maint)}</li>
                            <li>Tax: <span class="text-red-600">-${fmt.moneyPrecise(tax)}</span></li>
                            <li class="pt-1 border-t border-gray-200 font-bold ${cashFlow >= 0 ? 'text-blue-700' : 'text-red-600'}">
                                = Net Cash Flow: ${fmt.moneyPrecise(cashFlow)}
                            </li>
                        </ul>
                    </div>
                    
                    ${taxExplainer}
                </div>`
            );
        }
    },
    
    // --- CATEGORY: CALCULATIONS ---
    {
        id: 'investment',
        category: 'Math',
        title: 'Investment Growth (Compound)',
        formula: 'Balance_Next = (Balance_Current + Contribution) × (1 + Annual_Rate)^(1/12)',
        description: 'How your Stocks & Shares portfolio grows every month using exact effective annual compounding.',
        explain: (state) => {
            const growth = Number(state.personal.stockGrowth) || 0;
            const multiplier = Math.pow(Math.max(0, 1 + growth / 100), 1 / 12);
            const exampleStart = 10000;
            const exampleEnd = exampleStart * multiplier;
            const effectiveApy = (Math.pow(multiplier, 12) - 1) * 100;
            
            return (
                `<div class="space-y-2">
                    <p class="text-sm">We convert your Annual Growth Rate (${fmt.bold(growth + '%')}) into an exact effective Monthly Multiplier.</p>
                    
                    <div class="bg-slate-100 p-3 rounded font-mono text-sm border border-slate-200">
                        Multiplier = (1 + ${growth}%)^(1/12)<br>
                        Multiplier = ${multiplier.toFixed(6)}
                    </div>
                    
                    <div class="text-sm">
                        <strong>Example:</strong> If you start the month with ${fmt.money(exampleStart)}:
                        <br>
                        Result = ${fmt.money(exampleStart)} × ${multiplier.toFixed(6)}
                        <br>
                        New Balance = <strong>${fmt.moneyPrecise(exampleEnd)}</strong>
                    </div>
                    
                    <div class="text-xs text-gray-500 mt-2">
                        *Compounded 12 times a year, this equals exactly ${effectiveApy.toFixed(2)}% APY.
                    </div>
                </div>
            `
            );
        }
    },
    {
        id: 'inflation',
        category: 'Math',
        title: 'Inflation Adjustment (Real Terms)',
        formula: 'Real_Value = Nominal_Value / (1 + Inflation_Rate)^Years',
        description: 'If "Real Terms" is enabled, we discount future money to show what it is worth in today\'s purchasing power.',
        explain: (state) => {
            const enabled = state.settings.inflationAdjusted;
            const rate = Number(state.personal.rent.inflation) || 0;
            
            if (!enabled) {
                return `<div class="text-gray-500 italic">Inflation adjustment is currently <strong>DISABLED</strong>. All charts show "Nominal" (Future) money.</div>`;
            }
            
            return (
                `<div class="space-y-2">
                    <p class="text-sm">We divide all future values by a cumulative inflation factor (${rate}% per year).</p>
                    
                    <div class="grid grid-cols-3 gap-2 text-center text-sm mt-3">
                        <div class="bg-gray-50 p-2 rounded">
                            <div class="text-xs text-gray-500">Year 10 Value</div>
                            <div class="font-bold">£100k</div>
                        </div>
                        <div class="flex items-center justify-center text-gray-400">becomes</div>
                        <div class="bg-indigo-50 p-2 rounded border border-indigo-100">
                            <div class="text-xs text-indigo-500">Today's Money</div>
                            <div class="font-bold text-indigo-700">£${Math.round(100000 / Math.pow(1 + rate/100, 10)).toLocaleString()}</div>
                        </div>
                    </div>
                </div>
            `
            );
        }
    },

    // --- CATEGORY: TAXES ---
    {
        id: 'sdlt',
        category: 'Taxes',
        title: 'Stamp Duty Land Tax (SDLT)',
        formula: 'Σ (Band_Width × Rate) + 5% Surcharge (if additional) — England & NI',
        description: 'Upfront tax paid when buying a property in England & Northern Ireland. Rates depend on purchase price and buyer status.',
        explain: (state) => {
            const P = state.home;
            const price = Number(P.price) || 0;
            if (price <= 0) return 'Price is zero.';
            
            const eng = getEngine();
            const taxYear = (state.settings && state.settings.taxYear) || '2026/27';
            const sdlt = eng.getTaxConfig(taxYear).sdlt;
            const isFTB = Boolean(state.personal.isFTB);
            // Re-calculate to prove it
            let tax = eng.calculateStampDuty(price, 'personal', isFTB, taxYear);
            const stdZeroLimit = fmt.money(sdlt.bands[0].limit);
            const ftbZeroLimit = fmt.money(sdlt.ftbZeroLimit);
            const ftbMaxPrice = fmt.money(sdlt.ftbMaxPrice);
            const ftbRatePct = `${Math.round(sdlt.ftbRate * 100)}%`;
            
            let html = `<div>Property Price: ${fmt.bold(fmt.money(price))}</div>`;
            
            if (isFTB) {
                if (price > sdlt.ftbMaxPrice) {
                     html += `<div class="text-red-600 mt-2 font-bold text-sm">⚠️ First Time Buyer Relief Disqualified</div>
                              <div class="text-xs text-red-800">Price exceeds the ${ftbMaxPrice} strict cap. You pay Standard Rates (0% on first ${stdZeroLimit}).</div>`;
                } else if (price > sdlt.ftbZeroLimit) {
                    html += `<div class="text-green-700 mt-2 font-bold text-sm">✅ First Time Buyer Relief Applied</div>
                             <div class="text-xs text-green-800">0% on first ${ftbZeroLimit}. ${ftbRatePct} on remainder (up to ${ftbMaxPrice}).</div>`;
                } else {
                    html += `<div class="text-green-700 mt-2 font-bold text-sm">✅ First Time Buyer Relief Applied</div>
                             <div class="text-xs text-green-800">0% tax (Price is under ${ftbZeroLimit} threshold).</div>`;
                }
            } else {
                html += `<div class="mt-2 text-xs text-slate-500">Standard Home Mover rates apply (0% on first ${stdZeroLimit}).</div>`;
            }
            
            html += `<div class="mt-3 pt-3 border-t border-gray-200 flex justify-between items-center">
                        <span>Total Payable:</span>
                        <span class="text-lg font-bold text-indigo-700">${fmt.money(tax)}</span>
                     </div>`;
            return html;
        }
    },
    {
        id: 'mortgage',
        category: 'Loans',
        title: 'Mortgage Amortization',
        formula: 'M = P [ i(1 + i)^n ] / [ (1 + i)^n – 1 ]',
        description: 'Standard repayment mortgage. Payment covers interest + principal.',
        explain: (state) => {
            const H = state.home;
            const price = Number(H.price) || 0;
            const depositPct = Number(H.depositPct) || 0;
            const deposit = price * (depositPct / 100);
            const principal = price - deposit;
            const rate = Number(H.rate) || 0;
            const term = Number(H.term) || 1;
            
            const monthly = getEngine().calculateMortgage(principal, rate, term);
            
            return (
                `
                <div class="grid grid-cols-2 gap-2 text-sm mb-3">
                    <div class="text-slate-500">Loan Amount:</div><div class="text-right font-medium">${fmt.money(principal)}</div>
                    <div class="text-slate-500">Interest Rate:</div><div class="text-right font-medium">${rate}%</div>
                    <div class="text-slate-500">Term:</div><div class="text-right font-medium">${term} Years</div>
                </div>
                <div class="p-3 bg-slate-50 rounded border border-slate-200 text-center">
                    <div class="text-xs text-slate-500 uppercase tracking-wide">Monthly Payment</div>
                    <div class="text-xl font-bold text-slate-800">${fmt.moneyPrecise(monthly)}</div>
                </div>
            `
            );
        }
    },
    {
        id: 'cgt',
        category: 'Taxes',
        title: 'Capital Gains Tax (CGT)',
        formula: 'Taxable Gain × Rate (18% Basic / 24% Higher & Additional)',
        description: 'Tax on profit from selling assets (BTL Property or Shares).',
        explain: (state) => {
            const eng = getEngine();
            const taxYear = (state.settings && state.settings.taxYear) || '2026/27';
            const cfg = eng.getTaxConfig(taxYear);
            const rawBand = String((state.personal && state.personal.taxBand) || 'higher');
            const band = ['basic', 'higher', 'additional'].includes(rawBand) ? rawBand : 'additional';
            const rates = eng.getTaxRates(band, taxYear);
            const ratePct = Math.round(rates.cgt * 100) + '%';
            const basicCgtPct = Math.round(cfg.bands.basic.cgt * 100) + '%';
            const higherCgtPct = Math.round(cfg.bands.higher.cgt * 100) + '%';
            
            return (
                `<div class="mb-2 text-sm">
                    Your Tax Band: ${fmt.bold(band.charAt(0).toUpperCase() + band.slice(1))} (Tax Year ${escapeHtml(cfg.taxYear)})
                </div>
                <ul class="list-disc list-inside text-sm space-y-1 text-slate-600">
                    <li>Annual Allowance: ${fmt.bold(fmt.money(cfg.cgtAllowance))} (Tax Free)</li>
                    <li>Your Effective Rate: ${fmt.bold(ratePct)} (on excess)</li>
                    <li>Residential Property &amp; Shares: ${fmt.bold(basicCgtPct)} (basic) / ${fmt.bold(higherCgtPct)} (higher &amp; additional)</li>
                    <li>BTL acquisition cost basis includes purchase price, buying fees, and SDLT.</li>
                </ul>
            `
            );
        }
    }
];

if (typeof module !== 'undefined' && module.exports) {
    module.exports = AuditLogic;
} else {
    window.AuditLogic = AuditLogic;
}