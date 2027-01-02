const Engine = require('./engine');

// Helper to build default state (Top-level for all tests)
const buildState = (overrides = {}) => {
    const s = {
        personal: {
            liquidAssets: 50000, isaBalance: 20000, monthlySavings: 1000,
            stockGrowth: 8, taxBand: 'additional',
            rent: { current: 1500, inflation: 3 },
            isFTB: true
        },
        home: {
            active: true, price: 400000, depositPct: 25, term: 30, rate: 4.5,
            repairRate: 1.0, serviceCharge: 0, buyingCost: 2000, sellingCostPct: 1.5,
            renoCost: 60000, postWorkValue: 525000,
            lodger: { active: true, income: 900, years: 2 }
        },
        btl: {
            active: false, price: 200000, depositPct: 25, term: 30,
            ratePersonal: 4.5, rateCompany: 5.5,
            repairRate: 0.5, serviceCharge: 2000, rentYield: 5.0,
            wrappers: { personal: true, company: true }
        },
        settings: { valuationMode: 'liquid', stockCrash: false, propCrash: false }
    };
    // Deep merge overrides (simplified for test)
    if (overrides.personal) Object.assign(s.personal, overrides.personal);
    if (overrides.home) Object.assign(s.home, overrides.home);
    if (overrides.btl) Object.assign(s.btl, overrides.btl);
    if (overrides.settings) Object.assign(s.settings, overrides.settings);
    return s;
};

describe('Financial Engine Sanity Check', () => {
    test('Calculates Mortgage Correctly', () => {
        const p = Engine.calculateMortgage(200000, 4.5, 25);
        expect(p).toBeCloseTo(1111.66, 1);
    });

    test('Calculates Stamp Duty Correctly', () => {
        // Standard (Mover) £400k: 0 on 125k, 2% on 125k (2500), 5% on 150k (7500) = 10,000
        expect(Engine.calculateStampDuty(400000, 'personal', false)).toBe(10000);
        // FTB £400k (Relief applies): 0 on 300k, 5% on 100k = 5,000
        expect(Engine.calculateStampDuty(400000, 'personal', true)).toBe(5000);
        // FTB £550k (Relief Lost > 500k): Standard Rules = 17,500
        expect(Engine.calculateStampDuty(550000, 'personal', true)).toBe(17500);
        // Company £400k (+5% Surcharge): 10,000 (Base) + 5% of 400k (20,000) = 30,000
        expect(Engine.calculateStampDuty(400000, 'company', false)).toBe(30000);
    });
});

describe('Simulation Verification (New Asset Model)', () => {
    
    test('Property Growth Input: Higher growth increases Buy wealth', () => {
        // Case A: 1% Growth
        const V1 = buildState({ personal: { propertyGrowth: 1.0, liquidAssets: 100000 }, home: { active: true, price: 300000, renoCost: 0, lodger:{active:false} } });
        const res1 = Engine.simulateStrategies(V1).stratB.netWorth[9];

        // Case B: 5% Growth
        const V2 = buildState({ personal: { propertyGrowth: 5.0, liquidAssets: 100000 }, home: { active: true, price: 300000, renoCost: 0, lodger:{active:false} } });
        const res2 = Engine.simulateStrategies(V2).stratB.netWorth[9];

        expect(res2).toBeGreaterThan(res1);
        // Approx check: 300k * 1.05^10 vs 300k * 1.01^10
        // diff is large.
        expect(res2 - res1).toBeGreaterThan(100000);
    });

    test('Rent Strategy: Matches Historical Baseline', () => {
        const input = buildState();
        const data = Engine.simulateStrategies(input);
        
        // Re-baselined in Phase 2: 3% annual budget growth + exact 8.00% effective APY stock compounding
        expect(data.stratA.netWorthLiquid[9]).toBeCloseTo(304300.5, 1);
    });

    test('Buy Strategy: Liquid < Gross due to Fees', () => {
        const V = buildState({
            personal: { liquidAssets: 130000, isaBalance: 30000, monthlySavings: 1500, rent: { current: 2400, inflation: 3 }, taxBand: 'higher' },
            home: { active: true, price: 500000, depositPct: 20, term: 30, rate: 4.5, repairRate: 1.0, buyingCost: 2000, renoCost: 10000, postWorkValue: 510000, lodger: { active: false } }
        });
        
        const data = Engine.simulateStrategies(V);
        
        const gross = data.stratB.netWorth[9];
        const liquid = data.stratB.netWorthLiquid[9];
        
        expect(liquid).toBeLessThan(gross);
        expect(gross).toBeGreaterThan(600000);
    });

    test('Service Charge Impact: Wealth should be lower with SC', () => {
        // Scenario 1: No SC
        const V1 = buildState({ 
            personal: { liquidAssets: 100000 },
            home: { active: true, price: 300000, serviceCharge: 0, renoCost: 0 } 
        });
        const res1 = Engine.simulateStrategies(V1).stratB.netWorthLiquid[9];

        // Scenario 2: High SC (£3000/yr)
        const V2 = buildState({ 
            personal: { liquidAssets: 100000 },
            home: { active: true, price: 300000, serviceCharge: 3000, renoCost: 0 } 
        });
        const res2 = Engine.simulateStrategies(V2).stratB.netWorthLiquid[9];

        // Wealth should be significantly lower
        // Approx £3000 * 10 years + lost compounding ~ £40k+?
        expect(res2).toBeLessThan(res1);
        expect(res1 - res2).toBeGreaterThan(30000); 
    });

    test('Strategy F (Home + BTL): Correctly sums costs', () => {
        // We need enough cash for both
        const V = buildState({
            personal: { liquidAssets: 200000 },
            home: { active: true, price: 300000, depositPct: 10, buyingCost: 1000, renoCost: 0, serviceCharge: 0, lodger:{active:false} },
            btl: { active: true, price: 150000, depositPct: 25, buyingCost: 1000, serviceCharge: 2000, wrappers: { company: true } }
        });

        const data = Engine.simulateStrategies(V);
        
        expect(data.possibleF).toBe(true);
        
        // Check Breakdown for Year 1
        // Maint F should be: (Home Maint) + (BTL Maint) + (BTL SC)
        // Home Maint: 300k * 1% = 3000
        // BTL Maint: 150k * 0.5% = 750 + 2000 SC = 2750
        // Total: 5750
        
        const maintYear1 = data.stratF.breakdown.maintenance[0];
        expect(maintYear1).toBeCloseTo(5750, 0);
    });

    test('Lodger Tax: Rent-a-Room Relief applies correctly', () => {
        // Scenario 1: Tax Free (Income <= 7500/yr)
        const V1 = buildState({
            personal: { liquidAssets: 100000, taxBand: 'higher' },
            home: { active: true, price: 300000, renoCost: 0, lodger: { active: true, income: 600, years: 10 } }
        });
        // 600 * 12 = 7200 < 7500. Tax should be 0.
        // StratC DeadMoney should include reduced rent but no extra tax penalty
        // We can check implicitly by comparing with taxBand 'basic' -> should be identical
        
        const V2 = buildState({
            personal: { liquidAssets: 100000, taxBand: 'basic' },
            home: { active: true, price: 300000, renoCost: 0, lodger: { active: true, income: 600, years: 10 } }
        });
        
        const nw1 = Engine.simulateStrategies(V1).stratC.netWorth[9];
        const nw2 = Engine.simulateStrategies(V2).stratC.netWorth[9];
        expect(nw1).toBeCloseTo(nw2, 1); // Should be equal

        // Scenario 2: Taxed (Income = 1000/yr -> 12000/yr)
        // Taxable: 12000 - 7500 = 4500.
        // Higher Rate (40%) tax = 1800/yr.
        // Basic Rate (20%) tax = 900/yr.
        // Basic Rate person should be wealthier by ~900 * 10 (compounded)
        
        const V3 = buildState({
            personal: { liquidAssets: 100000, taxBand: 'higher' },
            home: { active: true, price: 300000, renoCost: 0, lodger: { active: true, income: 1000, years: 10 } }
        });
        const V4 = buildState({
            personal: { liquidAssets: 100000, taxBand: 'basic' },
            home: { active: true, price: 300000, renoCost: 0, lodger: { active: true, income: 1000, years: 10 } }
        });
        
        const nw3 = Engine.simulateStrategies(V3).stratC.netWorth[9];
        const nw4 = Engine.simulateStrategies(V4).stratC.netWorth[9];
        
        expect(nw4).toBeGreaterThan(nw3);
        expect(nw4 - nw3).toBeGreaterThan(9000); // At least the tax diff
    });

    test('Section 24 (Personal BTL): Higher Rate taxpayers pay more', () => {
        // Setup BTL Personal
        const V_Basic = buildState({
            personal: { liquidAssets: 100000, taxBand: 'basic' }, // 20%
            btl: { active: true, price: 200000, depositPct: 25, wrappers: { personal: true } }
        });
        const V_Higher = buildState({
            personal: { liquidAssets: 100000, taxBand: 'higher' }, // 40%
            btl: { active: true, price: 200000, depositPct: 25, wrappers: { personal: true } }
        });
        
        const nwBasic = Engine.simulateStrategies(V_Basic).stratE.netWorth[9];
        const nwHigher = Engine.simulateStrategies(V_Higher).stratE.netWorth[9];
        
        // Basic rate payer effectively pays 0 extra tax if loan interest covers profit?
        // With S24, Basic payer gets 20% relief on interest, and pays 20% on profit.
        // Higher payer pays 40% on profit, but only 20% relief. 
        // So Higher payer suffers.
        
        expect(nwBasic).toBeGreaterThan(nwHigher);
    });

    test('ISA Limit: Excess savings spill to GIA', () => {
        const V = buildState({
            personal: { monthlySavings: 4000, isaBalance: 0, liquidAssets: 50000 } // Start with cash to generate taxable gain > £3k
        });
        
        // Year 1: Save 4000 * 12 = 48000.
        // ISA Cap = 20000.
        // GIA = 28000.
        // Growth applied.
        
        const res = Engine.simulateStrategies(V);
        // Access internal state? No, result doesn't expose ISA/GIA split directly in `stratA` object 
        // except via `liquidHistory`.
        // But `liquidHistory` sums them.
        // Wait, `invest` function logic is internal.
        // However, we can deduce it from tax? 
        // GIA growth is taxed. ISA is not.
        // But tax is only applied on exit in this model?
        // `stratA` has `netWorth` (Gross) and `netWorthLiquid` (After CGT).
        
        // If we put 48k in ISA (impossible), liquid = gross.
        // If we put 28k in GIA, liquid < gross (if growth > 0).
        
        // Let's check liquid vs gross.
        const gross = res.stratA.netWorth[0];
        const liquid = res.stratA.netWorthLiquid[0];
        
        // With 8% growth, there is gain.
        // GIA gain is taxed at 20% (Higher rate CGT).
        // ISA gain is 0 tax.
        
        expect(liquid).toBeLessThan(gross); // Proves GIA was used and taxed
    });

    test('Market Crash Simulator: Year 1 drop', () => {
        const V = buildState({
            personal: { propertyGrowth: 3.0, liquidAssets: 100000 },
            home: { active: true, price: 300000, renoCost: 0 },
            settings: { propCrash: true }
        });
        
        const res = Engine.simulateStrategies(V);
        
        // Year 1 House Value
        // Start: 300k
        // Normal Year 1: 300k * 1.03 = 309k
        // Crash Year 1: 309k * 0.85 = 262.65k
        // `houseB` is private in engine, but `netWorth` reflects it.
        // Net Worth = House - Debt + Cash.
        // Debt start = 225k. Debt Year 1 slightly less.
        
        // Let's compare with Normal run
        const V_Normal = buildState({
            personal: { propertyGrowth: 3.0, liquidAssets: 100000 },
            home: { active: true, price: 300000, renoCost: 0 },
            settings: { propCrash: false }
        });
        const resNormal = Engine.simulateStrategies(V_Normal).stratB.netWorth[0];
        const resCrash = res.stratB.netWorth[0];
        
        expect(resCrash).toBeLessThan(resNormal);
        expect(resNormal - resCrash).toBeGreaterThan(40000); // ~46k diff expected
    });

    test('Selling Fee Impact: Higher fee reduces liquid wealth', () => {
        // Case A: 0% Fee
        const V1 = buildState({ 
            personal: { liquidAssets: 100000 },
            home: { active: true, price: 300000, renoCost: 0, sellingCostPct: 0 } 
        });
        const res1 = Engine.simulateStrategies(V1).stratB.netWorthLiquid[9];

        // Case B: 2% Fee
        const V2 = buildState({ 
            personal: { liquidAssets: 100000 },
            home: { active: true, price: 300000, renoCost: 0, sellingCostPct: 2.0 } 
        });
        const res2 = Engine.simulateStrategies(V2).stratB.netWorthLiquid[9];

        // Result 1 should be > Result 2
        // House Value at Y10 ~ 403k
        // 2% of 403k = 8k.
        expect(res1).toBeGreaterThan(res2);
        expect(res1 - res2).toBeGreaterThan(7000); 
    });
});

describe('Sensitivity Matrix Verification', () => {
    test('Matrix returns 5x5 grid with correct labels', () => {
        const V = buildState({
            personal: { liquidAssets: 100000, propertyGrowth: 3.0 },
            home: { active: true, price: 300000, rate: 4.5, renoCost: 0 }
        });
        
        const matrix = Engine.calculateSensitivityMatrix(V);
        
        expect(matrix.rows.length).toBe(5);
        expect(matrix.rows[0].length).toBe(5);
        expect(matrix.xLabels).toContain('3.0%');
        expect(matrix.yLabels).toContain('4.5%');
    });

    test('High growth favors Buy, High rate favors Rent', () => {
        const V = buildState({
            personal: { liquidAssets: 100000, propertyGrowth: 3.0 },
            home: { active: true, price: 300000, rate: 4.5, renoCost: 0 }
        });
        
        const matrix = Engine.calculateSensitivityMatrix(V);
        
        const bestForRent = matrix.rows[0][0]; // Highest Rate (6.5%), Lowest Growth (1.0%)
        const bestForBuy = matrix.rows[4][4];  // Lowest Rate (2.5%), Highest Growth (5.0%)
        
        expect(bestForRent.winner).toBe('Rent');
        expect(bestForBuy.winner).toBe('Buy');
    });
});

describe('Inflation Adjustment (Real Terms)', () => {
    test('Adjusts future values correctly', () => {
        const nominal = {
            stratA: { netWorth: [10300, 10609], netWorthLiquid: [10300, 10609] },
            stratB: { netWorth: [20600, 21218], netWorthLiquid: [20600, 21218] }
        };
        const inflationRate = 3.0;
        
        const real = Engine.adjustForInflation(nominal, inflationRate);
        
        // Year 1: 10300 / 1.03 = 10000
        expect(real.stratA.netWorth[0]).toBeCloseTo(10000, 0);
        
        // Year 2: 10609 / (1.03^2) = 10609 / 1.0609 = 10000
        expect(real.stratA.netWorth[1]).toBeCloseTo(10000, 0);
        
        // Ensure StratB also adjusted
        expect(real.stratB.netWorth[0]).toBeCloseTo(20000, 0);
    });
});

describe('Mortgage Overpayments', () => {
    test('Overpaying reduces total interest', () => {
        const base = {
            personal: { liquidAssets: 100000, monthlySavings: 2000, rent: {current:1000, inflation:3}, propertyGrowth:3, stockGrowth:7, isaBalance:0 },
            home: { active: true, price: 300000, depositPct: 10, rate: 5.0, term: 25, overpayment: 0, renoCost: 0, lodger:{active:false} }
        };
        
        // Scenario A: No Overpayment
        const VA = buildState(base);
        const resA = Engine.simulateStrategies(VA).stratB;
        
        // Scenario B: £500/mo Overpayment
        const VB = buildState(base);
        VB.home.overpayment = 500;
        const resB = Engine.simulateStrategies(VB).stratB;
        
        // Interest paid in first 10 years
        // Array sums
        const sumInt = (arr) => arr.slice(0, 10).reduce((a, b) => a + b, 0);
        const intA = sumInt(resA.breakdown.interest);
        const intB = sumInt(resB.breakdown.interest);
        
        expect(intB).toBeLessThan(intA);
        // Approx check: 500/mo * 12 * 10 = 60k extra paid.
        // Principal reduces faster, so interest drops.
    });

    test('BTL Overpayment reduces total interest (Strat D)', () => {
        const base = {
            personal: { liquidAssets: 100000, monthlySavings: 2000, rent: {current:1000, inflation:3}, propertyGrowth:3, stockGrowth:7, isaBalance:0 },
            btl: { active: true, price: 200000, depositPct: 25, term: 25, overpayment: 0, wrappers: { company: true } }
        };
        
        // Scenario A: No Overpayment
        const VA = buildState(base);
        const resA = Engine.simulateStrategies(VA).stratD;
        
        // Scenario B: £500/mo Overpayment
        const VB = buildState(base);
        VB.btl.overpayment = 500;
        const resB = Engine.simulateStrategies(VB).stratD;
        
        const sumInt = (arr) => arr.slice(0, 10).reduce((a, b) => a + b, 0);
        const intA = sumInt(resA.breakdown.interest);
        const intB = sumInt(resB.breakdown.interest);
        
        expect(intB).toBeLessThan(intA);
    });
});

describe('Lifecycle & Edge Cases', () => {
    test('Mortgage Payoff: Wealth continues to grow after term ends', () => {
        const V = buildState({
            personal: { liquidAssets: 200000 },
            home: { active: true, price: 400000, depositPct: 25, term: 20, rate: 4.0, renoCost: 0, lodger:{active:false} } // 20 Year Term
        });
        
        const res = Engine.simulateStrategies(V).stratB;
        const years = res.netWorth.length; // 40
        
        // 1. Check Payoff
        // Interest paid in Year 25 should be 0 (Cumulative interest should stop growing)
        expect(res.breakdown.interest[24] - res.breakdown.interest[23]).toBeCloseTo(0, 1);
        
        // 2. Check Stability (No NaNs)
        expect(res.netWorthLiquid[30]).not.toBeNaN();
        
        // 3. Check Growth
        // Year 30 wealth > Year 20 wealth
        expect(res.netWorthLiquid[29]).toBeGreaterThan(res.netWorthLiquid[19]);
    });

    test('Zero Debt / Cash Purchase: Handles 0 term gracefully', () => {
        // Simulating a cash buy via 100% deposit or 0 term (if supported, currently calcMortgage handles 0 rate, but term 0 might need check)
        // Let's test 100% deposit
        const V = buildState({
            personal: { liquidAssets: 500000 },
            home: { active: true, price: 400000, depositPct: 100, term: 30, renoCost: 0, lodger:{active:false} }
        });
        
        const res = Engine.simulateStrategies(V).stratB;
        
        expect(res.breakdown.interest[0]).toBe(0);
        expect(res.netWorthLiquid[10]).not.toBeNaN();
        expect(res.netWorthLiquid[10]).toBeGreaterThan(0);
    });
});

describe('BTL Mortgage Types', () => {
    test('Interest Only pays less monthly but builds no equity via principal', () => {
        const base = {
            personal: { liquidAssets: 100000, monthlySavings: 1000, rent: {current:1000, inflation:3}, propertyGrowth:0, stockGrowth:0, isaBalance:0 },
            btl: { active: true, price: 200000, depositPct: 25, term: 25, rateCompany: 5.0, wrappers: { company: true } }
        };

        // Case A: Repayment
        const V_Repay = buildState(base);
        V_Repay.btl.mortgageType = 'repayment';
        const resA = Engine.simulateStrategies(V_Repay).stratD;

        // Case B: Interest Only
        const V_IntOnly = buildState(base);
        V_IntOnly.btl.mortgageType = 'interestOnly';
        const resB = Engine.simulateStrategies(V_IntOnly).stratD;

        // 1. Check Total Interest Paid over 25 years
        // Repayment pays less total interest because debt reduces
        const intA_Total = resA.breakdown.interest[24]; // Cumulative at Y25
        const intB_Total = resB.breakdown.interest[24];
        
        expect(intA_Total).toBeLessThan(intB_Total);

        // 2. Net Worth Check (0% Growth Environment)
        // Repayment pays down 5% debt. Interest Only keeps cash (0% return).
        // So Repayment Net Worth > Interest Only Net Worth.
        
        const nwA = resA.netWorth[24];
        const nwB = resB.netWorth[24];
        
        expect(nwA).toBeGreaterThan(nwB);
    });
});

describe('P0 Regression Tests (2026/27 Tax, Basis, Real Terms, Matrix)', () => {
    test('TAX_CONFIG exposes UK 2026/27 dividend rates and getTaxRates matches', () => {
        expect(Engine.TAX_CONFIG.taxYear).toBe('2026/27');
        expect(Engine.TAX_CONFIG.sdlt.additionalSurcharge).toBe(0.05);
        expect(Engine.getTaxRates('basic').div).toBe(0.1075);
        expect(Engine.getTaxRates('higher').div).toBe(0.3575);
        expect(Engine.getTaxRates('additional').div).toBe(0.3935);
    });

    test('Strategy.invest uses pro-rata GIA cost basis on withdrawal (never negative)', () => {
        const strat = new Engine.RentStrategy('Test', {
            taxBand: 'higher',
            liquidAssets: 10000,
            isaBalance: 0,
            monthlySavings: 0,
            stockGrowth: 0,
            propertyGrowth: 0,
            rent: { current: 0, inflation: 0 }
        });
        // Simulate 100% gain: £10k basis, £20k market value
        strat.gia = 20000;
        strat.giaBasis = 10000;

        // Withdraw £15k (75% of GIA) — previously drove giaBasis to -£5k!
        strat.invest(-15000, 1);

        expect(strat.gia).toBeCloseTo(5000, 2);
        expect(strat.giaBasis).toBeCloseTo(2500, 2);
        expect(strat.giaBasis).toBeGreaterThanOrEqual(0);
    });

    test('Initial ISA > liquidAssets clamps cleanly across all strategy constructors', () => {
        const input = buildState({
            personal: { liquidAssets: 50000, isaBalance: 80000 },
            home: { active: true, price: 200000, depositPct: 10, buyingCost: 0, renoCost: 0, lodger: { active: false } },
            btl: { active: true, price: 100000, depositPct: 25, buyingCost: 0, wrappers: { company: true, personal: true } }
        });

        const rent = new Engine.RentStrategy('R', input.personal);
        expect(rent.isa).toBe(50000);
        expect(rent.gia).toBe(0);
        expect(rent.giaBasis).toBe(0);

        const buy = new Engine.BuyStrategy('B', input);
        expect(buy.gia).toBe(0);
        expect(buy.isa).toBe(30000);

        const btl = new Engine.BTLStrategy('D', input, 'company');
        expect(btl.gia).toBe(0);
        expect(btl.isa).toBeGreaterThanOrEqual(0);

        const hybrid = new Engine.HybridStrategy('F', input);
        expect(hybrid.gia).toBe(0);
        expect(hybrid.isa).toBeGreaterThanOrEqual(0);
    });

    test('adjustForInflation discounts liquidHistory, deadMoney, breakdown, and totalInterest while keeping Day-0 fees un-discounted', () => {
        const nominal = {
            stratA: {
                netWorth: [10300, 10609],
                netWorthLiquid: [10300, 10609],
                liquidHistory: [10300, 10609],
                deadMoney: [5000 + 1030, 5000 + 1030 + 1060.9], // Day-0 £5k + Y1 £1030 + Y2 £1060.9
                breakdown: {
                    fees: [5000, 5000],
                    interest: [1030, 1030 + 1060.9],
                    maintenance: [0, 0],
                    tax: [0, 0],
                    rent: [0, 0]
                },
                totalInterest: [1030, 1030 + 1060.9]
            }
        };

        const real = Engine.adjustForInflation(nominal, 3.0);

        expect(real.stratA.liquidHistory[0]).toBeCloseTo(10000, 2);
        expect(real.stratA.liquidHistory[1]).toBeCloseTo(10000, 2);
        expect(real.stratA.breakdown.fees[0]).toBeCloseTo(5000, 2);
        expect(real.stratA.breakdown.fees[1]).toBeCloseTo(5000, 2);
        expect(real.stratA.breakdown.interest[0]).toBeCloseTo(1000, 2);
        expect(real.stratA.breakdown.interest[1]).toBeCloseTo(2000, 2);
        expect(real.stratA.totalInterest[1]).toBeCloseTo(2000, 2);
        expect(real.stratA.deadMoney[0]).toBeCloseTo(6000, 2);
        expect(real.stratA.deadMoney[1]).toBeCloseTo(7000, 2);

        // Consistency check on full simulation: Rent Exit Tax (liquidHistory - netWorthLiquid) stays positive
        const V = buildState({ personal: { liquidAssets: 100000, stockGrowth: 8, rent: { current: 1500, inflation: 3 } } });
        const simReal = Engine.adjustForInflation(Engine.simulateStrategies(V), 3.0);
        const exitTaxReal = simReal.stratA.liquidHistory[9] - simReal.stratA.netWorthLiquid[9];
        expect(exitTaxReal).toBeGreaterThanOrEqual(0);
    });

    test('calculateSensitivityMatrix returns null when home inactive, clamps negative rates, and respects valuationMode/inflationAdjusted', () => {
        const disabled = buildState({ home: { active: false } });
        expect(Engine.calculateSensitivityMatrix(disabled)).toBeNull();

        const lowRate = buildState({
            personal: { liquidAssets: 100000, propertyGrowth: 3.0 },
            home: { active: true, price: 300000, rate: 0.5, renoCost: 0 }
        });
        const mLow = Engine.calculateSensitivityMatrix(lowRate);
        expect(mLow).not.toBeNull();
        mLow.yLabels.forEach(lbl => {
            expect(parseFloat(lbl)).toBeGreaterThanOrEqual(0);
        });

        const liquidState = buildState({
            personal: { liquidAssets: 100000, propertyGrowth: 3.0, rent: { current: 1500, inflation: 3 } },
            home: { active: true, price: 300000, rate: 4.5, renoCost: 0 },
            settings: { valuationMode: 'liquid', inflationAdjusted: false }
        });
        const grossState = JSON.parse(JSON.stringify(liquidState));
        grossState.settings.valuationMode = 'gross';
        const realState = JSON.parse(JSON.stringify(liquidState));
        realState.settings.inflationAdjusted = true;

        const mLiquid = Engine.calculateSensitivityMatrix(liquidState);
        const mGross = Engine.calculateSensitivityMatrix(grossState);
        const mReal = Engine.calculateSensitivityMatrix(realState);

        expect(mGross.rows[2][2].val).not.toBeCloseTo(mLiquid.rows[2][2].val, 0);
        expect(Math.abs(mReal.rows[2][2].val)).toBeLessThan(Math.abs(mLiquid.rows[2][2].val));
    });
});

describe('Phase 2 Regression Tests (2027/28 Regime, Marginal Corp Tax, Budget Growth, APY, Shortfalls)', () => {
    test('TAX_REGIMES exposes 2027/28 Budget 2026 property income tax rates and Section 24 relief', () => {
        expect(Engine.TAX_REGIMES['2026/27'].bands.higher.propertyIncome).toBe(0.40);
        expect(Engine.TAX_REGIMES['2026/27'].bands.higher.section24Relief).toBe(0.20);
        expect(Engine.getTaxRates('basic', '2027/28').propertyIncome).toBe(0.24);
        expect(Engine.getTaxRates('higher', '2027/28').propertyIncome).toBe(0.44);
        expect(Engine.getTaxRates('additional', '2027/28').propertyIncome).toBe(0.49);
        expect(Engine.getTaxRates('higher', '2027/28').section24Relief).toBe(0.24);

        const base26 = buildState({
            personal: { liquidAssets: 120000, taxBand: 'higher' },
            home: { active: true, price: 300000, renoCost: 0, lodger: { active: true, income: 1000, years: 10 } },
            btl: { active: true, price: 200000, depositPct: 25, rentYield: 6.0, wrappers: { personal: true, company: false } },
            settings: { taxYear: '2026/27' }
        });
        const base27 = JSON.parse(JSON.stringify(base26));
        base27.settings.taxYear = '2027/28';

        const r26 = Engine.simulateStrategies(base26);
        const r27 = Engine.simulateStrategies(base27);

        expect(r27.stratC.netWorth[9]).toBeLessThan(r26.stratC.netWorth[9]);
        expect(r27.stratE.netWorth[9]).toBeLessThan(r26.stratE.netWorth[9]);
        expect(r27.stratE.breakdown.tax[9]).toBeGreaterThan(r26.stratE.breakdown.tax[9]);
    });

    test('calculateCorpTax implements HMRC marginal relief bands (19% / 26.5% / 25%)', () => {
        expect(Engine.calculateCorpTax(0)).toBe(0);
        expect(Engine.calculateCorpTax(50000)).toBeCloseTo(9500, 2);
        expect(Engine.calculateCorpTax(150000)).toBeCloseTo(36000, 2);
        expect(Engine.calculateCorpTax(250000)).toBeCloseTo(62500, 2);
        expect(Engine.calculateCorpTax(300000)).toBeCloseTo(75000, 2);

        // Ltd Co exit gain > £50k pays strictly more than flat 19%
        const gain = 150000;
        const ratesNoDiv = { ...Engine.getTaxRates('higher'), div: 0 };
        const exitWithMarginal = Engine.getExitVal(0, 0, 0, 300000, 0, 'company', ratesNoDiv, 0, 0, 150000, '2026/27');
        const flat19Exit = 300000 - gain * 0.19;
        expect(exitWithMarginal.liquid).toBeLessThan(flat19Exit);
        expect(300000 - exitWithMarginal.liquid).toBeCloseTo(36000, 2);
    });

    test('Budget inflation increases long-term Rent wealth vs fixed nominal budget', () => {
        const inflating = buildState({ personal: { budgetGrowth: 3.0, rent: { current: 1500, inflation: 3.0 }, monthlySavings: 1000 } });
        const fixed = buildState({ personal: { budgetGrowth: 0.0, rent: { current: 1500, inflation: 3.0 }, monthlySavings: 1000 } });

        const rInflating = Engine.simulateStrategies(inflating).stratA.netWorthLiquid[39];
        const rFixed = Engine.simulateStrategies(fixed).stratA.netWorthLiquid[39];

        expect(rInflating).toBeGreaterThan(rFixed + 500000);
    });

    test('Stock compounding uses exact effective APY', () => {
        const input = buildState({
            personal: {
                liquidAssets: 10000,
                isaBalance: 10000,
                monthlySavings: 0,
                rent: { current: 0, inflation: 0 },
                budgetGrowth: 0,
                stockGrowth: 8.0
            }
        });
        const res = Engine.simulateStrategies(input);
        expect(res.stratA.netWorth[0]).toBeCloseTo(10800.00, 2);
        expect(res.stratA.netWorthLiquid[0]).toBeCloseTo(10800.00, 2);
    });

    test('Unfunded cashflow shortfalls are tracked, lower net worth, and deflate in real terms', () => {
        const input = buildState({
            personal: {
                liquidAssets: 1000,
                isaBalance: 0,
                monthlySavings: 0,
                rent: { current: 2000, inflation: 5.0 },
                budgetGrowth: 0,
                stockGrowth: 0
            }
        });
        const res = Engine.simulateStrategies(input);
        expect(res.stratA.firstShortfallYear).toBe(2);
        expect(res.stratA.shortfallHistory[0]).toBe(0);
        expect(res.stratA.shortfallHistory[1]).toBeGreaterThan(0);
        expect(res.stratA.shortfallHistory[9]).toBeGreaterThan(res.stratA.shortfallHistory[1]);
        expect(res.stratA.netWorth[1]).toBeLessThan(0);
        expect(res.stratA.netWorthLiquid[1]).toBeLessThan(0);

        const real = Engine.adjustForInflation(res, 5.0);
        expect(real.stratA.shortfallHistory[9]).toBeLessThan(res.stratA.shortfallHistory[9]);
        expect(real.stratA.netWorth[9] + real.stratA.shortfallHistory[9]).toBeCloseTo(0, 2);
    });

    test('H1: unfundedShortfall is repaid from positive surpluses before investing while peakShortfall persists', () => {
        const strat = new Engine.RentStrategy('Repay', {
            taxBand: 'higher',
            liquidAssets: 0,
            isaBalance: 0,
            monthlySavings: 0,
            stockGrowth: 0,
            propertyGrowth: 0,
            rent: { current: 0, inflation: 0 }
        });
        strat.invest(-1000, 1.01, '2026/27');
        expect(strat.unfundedShortfall).toBeCloseTo(1000, 2);
        expect(strat.peakShortfall).toBeCloseTo(1000, 2);

        // Partial repayment leaves £400 shortfall and £0 invested
        strat.invest(600, 1.01, '2026/27');
        expect(strat.unfundedShortfall).toBeCloseTo(400, 2);
        expect(strat.isa).toBe(0);
        expect(strat.gia).toBe(0);

        // Remaining £400 repaid, only £200 excess invested
        strat.invest(600, 1.0, '2026/27');
        expect(strat.unfundedShortfall).toBe(0);
        expect(strat.isa).toBeCloseTo(200, 2);
        expect(strat.peakShortfall).toBeCloseTo(1000, 2);

        // Realistic BuyStrategy early-deficit scenario repays shortfall before accumulating stocks
        const input = buildState({
            personal: { liquidAssets: 35000, isaBalance: 0, monthlySavings: 0, rent: { current: 1400, inflation: 3 }, budgetGrowth: 3, stockGrowth: 8 },
            home: { active: true, price: 300000, depositPct: 10, term: 25, rate: 5.0, repairRate: 1.0, serviceCharge: 0, buyingCost: 2000, renoCost: 0, lodger: { active: false } }
        });
        const buy = Engine.simulateStrategies(input).stratB;
        expect(buy.firstShortfallYear).not.toBeNull();
        expect(buy.peakShortfallHistory[39]).toBeGreaterThan(0);
        expect(buy.shortfallHistory[39]).toBe(0);
        expect(buy.liquidHistory[39]).toBeGreaterThan(0);
    });

    test('H2: Section 24 relief is capped at positive property profit so 2027/28 never lowers tax', () => {
        // Higher-rate 75% LTV £200k IO BTL at 6% rate, 5% yield, 0.5% repair + £1,500 SC:
        // taxableProfit = £625/mo, interest = £750/mo -> relief capped at £625/mo (£1,500/yr in both regimes)
        const base26 = buildState({
            personal: { liquidAssets: 150000, taxBand: 'higher', rent: { current: 0, inflation: 0 }, budgetGrowth: 0, stockGrowth: 0, propertyGrowth: 0 },
            home: { active: false },
            btl: { active: true, price: 200000, depositPct: 25, term: 25, ratePersonal: 6.0, rateCompany: 6.0, repairRate: 0.5, serviceCharge: 1500, rentYield: 5.0, mortgageType: 'interestOnly', wrappers: { personal: true, company: false } },
            settings: { taxYear: '2026/27' }
        });
        const base27 = JSON.parse(JSON.stringify(base26));
        base27.settings.taxYear = '2027/28';

        const r26 = Engine.simulateStrategies(base26);
        const r27 = Engine.simulateStrategies(base27);
        expect(r26.stratE.breakdown.tax[0]).toBeCloseTo(1500, 2);
        expect(r27.stratE.breakdown.tax[0]).toBeCloseTo(1500, 2);
        expect(r27.stratE.netWorth[9]).toBeLessThanOrEqual(r26.stratE.netWorth[9] + 1e-6);

        // Uncapped case (taxableProfit £1,000/mo > interest £500/mo) across all bands under 2027/28:
        const expected27Tax = {
            basic: ((1000 * 0.24) - (500 * 0.24)) * 12,      // £1,440
            higher: ((1000 * 0.44) - (500 * 0.24)) * 12,     // £3,840
            additional: ((1000 * 0.49) - (500 * 0.24)) * 12  // £4,440
        };
        ['basic', 'higher', 'additional'].forEach(band => {
            const input = buildState({
                personal: { liquidAssets: 200000, taxBand: band, rent: { current: 0, inflation: 0 }, budgetGrowth: 0, stockGrowth: 0, propertyGrowth: 0 },
                home: { active: false },
                btl: { active: true, price: 200000, depositPct: 25, term: 25, ratePersonal: 4.0, rateCompany: 4.0, repairRate: 0, serviceCharge: 0, rentYield: 6.0, mortgageType: 'interestOnly', wrappers: { personal: true, company: false } },
                settings: { taxYear: '2027/28' }
            });
            const res = Engine.simulateStrategies(input);
            expect(res.stratE.breakdown.tax[0]).toBeCloseTo(expected27Tax[band], 2);
        });
    });

    test('M1: cashflow-negative Ltd Co BTL tracks coShortfallHistory and firstCoShortfallYear', () => {
        const input = buildState({
            personal: { liquidAssets: 120000, taxBand: 'higher', monthlySavings: 0, rent: { current: 0, inflation: 0 }, budgetGrowth: 0, stockGrowth: 0, propertyGrowth: 0 },
            home: { active: false },
            btl: { active: true, price: 250000, depositPct: 25, term: 25, rateCompany: 7.0, ratePersonal: 7.0, repairRate: 0.5, serviceCharge: 1500, rentYield: 4.0, mortgageType: 'repayment', wrappers: { company: true, personal: false } }
        });
        const res = Engine.simulateStrategies(input);
        expect(res.stratD.firstCoShortfallYear).toBe(1);
        expect(res.stratD.coShortfallHistory[9]).toBeGreaterThan(0);
        expect(res.stratD.peakCoShortfallHistory[9]).toBeGreaterThanOrEqual(res.stratD.coShortfallHistory[9]);

        const real = Engine.adjustForInflation(res, 3.0);
        expect(real.stratD.coShortfallHistory[9]).toBeLessThan(res.stratD.coShortfallHistory[9]);
    });

    test('M2: exit-year Corp Tax stacks gain on top of annualCoProfit (no double £50k band)', () => {
        const ratesNoDiv = { ...Engine.getTaxRates('higher'), div: 0 };
        const exitSeparate = Engine.getExitVal(0, 0, 0, 300000, 0, 'company', ratesNoDiv, 0, 0, 250000, '2026/27', 0);
        const exitStacked = Engine.getExitVal(0, 0, 0, 300000, 0, 'company', ratesNoDiv, 0, 0, 250000, '2026/27', 50000);
        // £50k gain alone pays 19% (£9,500); stacked on £50k annual profit it pays 26.5% (£13,250)
        expect(300000 - exitSeparate.liquid).toBeCloseTo(9500, 2);
        expect(300000 - exitStacked.liquid).toBeCloseTo(13250, 2);
    });

    test('M4: getBudgetGrowthPct handles undefined, null, empty, NaN, and clamps below -99%', () => {
        expect(Engine.getBudgetGrowthPct({ rent: { inflation: 3 } })).toBe(3);
        expect(Engine.getBudgetGrowthPct({ budgetGrowth: null, rent: { inflation: 3 } })).toBe(3);
        expect(Engine.getBudgetGrowthPct({ budgetGrowth: '', rent: { inflation: 3 } })).toBe(3);
        expect(Engine.getBudgetGrowthPct({ budgetGrowth: NaN, rent: { inflation: 2.5 } })).toBe(2.5);
        expect(Engine.getBudgetGrowthPct({ budgetGrowth: 0, rent: { inflation: 3 } })).toBe(0);
        expect(Engine.getBudgetGrowthPct({ budgetGrowth: -150, rent: { inflation: 3 } })).toBe(-99);
    });
});

describe('Post-Merge Review Fixes (H1, H2, M2, M5, M6)', () => {
    test('H1: loss-making Ltd Co BTL preserves negative net proceeds in Liquid Net Worth', () => {
        const input = buildState({
            personal: { liquidAssets: 120000, taxBand: 'higher', monthlySavings: 0, rent: { current: 0, inflation: 0 }, budgetGrowth: 0, stockGrowth: 0, propertyGrowth: 0 },
            home: { active: false },
            btl: { active: true, price: 250000, depositPct: 25, term: 25, rateCompany: 7.0, ratePersonal: 7.0, repairRate: 0.5, serviceCharge: 1500, rentYield: 4.0, mortgageType: 'repayment', wrappers: { company: true, personal: false } },
            settings: { propCrash: true, taxYear: '2026/27' }
        });
        const res = Engine.simulateStrategies(input);
        expect(res.stratD.netWorth[14]).toBeLessThan(0);
        expect(res.stratD.netWorthLiquid[14]).toBeLessThanOrEqual(res.stratD.netWorth[14]);

        // Direct getExitVal check when proceeds + cashCo < 0
        const exit = Engine.getExitVal(0, 0, 0, 100000, 100000, 'company', Engine.getTaxRates('higher'), -50000, 0.015, 100000, '2026/27', 0);
        expect(exit.liquid).toBe(-50000);
        expect(exit.liquid).toBeLessThanOrEqual(exit.gross);

        // HybridStrategy check when BTL proceeds + coCash < 0
        const hyInput = buildState({
            personal: { liquidAssets: 300000, taxBand: 'higher', monthlySavings: 0, rent: { current: 0, inflation: 0 }, budgetGrowth: 0, stockGrowth: 0, propertyGrowth: 0 },
            home: { active: true, price: 200000, depositPct: 10, term: 25, rate: 4.5, repairRate: 0, serviceCharge: 0, buyingCost: 0, sellingCostPct: 0, renoCost: 0, lodger: { active: false } },
            btl: { active: true, price: 200000, depositPct: 25, term: 25, rateCompany: 7.0, ratePersonal: 7.0, repairRate: 0, serviceCharge: 0, rentYield: 4.0, buyingCost: 0, sellingCostPct: 0, mortgageType: 'repayment', wrappers: { company: true, personal: false } }
        });
        const hy = new Engine.HybridStrategy('Hybrid Loss', hyInput);
        hy.coCash = -100000;
        hy.houseValueBTL = 150000;
        hy.debtBTL = 150000;
        hy.calculateExit(1, hyInput, Engine.getTaxRates('higher'));
        expect(hy.netWorthLiquid[0]).toBeLessThanOrEqual(hy.netWorth[0]);
    });

    test('H2: Real Terms peakShortfallHistory and peakCoShortfallHistory deflate at peak year (non-decreasing)', () => {
        const input = buildState({
            personal: { liquidAssets: 35000, isaBalance: 0, monthlySavings: 0, rent: { current: 1400, inflation: 3 }, budgetGrowth: 3, stockGrowth: 8 },
            home: { active: true, price: 300000, depositPct: 10, term: 25, rate: 5.0, repairRate: 1.0, serviceCharge: 0, buyingCost: 2000, renoCost: 0, lodger: { active: false } }
        });
        const nom = Engine.simulateStrategies(input);
        const real = Engine.adjustForInflation(nom, 3.0);

        for (let i = 1; i < real.stratB.peakShortfallHistory.length; i++) {
            expect(real.stratB.peakShortfallHistory[i]).toBeGreaterThanOrEqual(real.stratB.peakShortfallHistory[i - 1] - 1e-6);
        }
        expect(real.stratB.peakShortfallHistory[39]).toBeGreaterThan(15000);

        // Also confirm peakCoShortfallHistory stays non-decreasing
        const coInput = buildState({
            personal: { liquidAssets: 120000, taxBand: 'higher', monthlySavings: 0, rent: { current: 0, inflation: 0 }, budgetGrowth: 0, stockGrowth: 0, propertyGrowth: 0 },
            home: { active: false },
            btl: { active: true, price: 250000, depositPct: 25, term: 25, rateCompany: 7.0, ratePersonal: 7.0, repairRate: 0.5, serviceCharge: 1500, rentYield: 4.0, mortgageType: 'repayment', wrappers: { company: true, personal: false } }
        });
        const coReal = Engine.adjustForInflation(Engine.simulateStrategies(coInput), 3.0);
        for (let i = 1; i < coReal.stratD.peakCoShortfallHistory.length; i++) {
            expect(coReal.stratD.peakCoShortfallHistory[i]).toBeGreaterThanOrEqual(coReal.stratD.peakCoShortfallHistory[i - 1] - 1e-6);
        }
    });

    test('M2: Sensitivity Matrix keeps exactly one isCenter cell for low non-integer mortgage rates', () => {
        [0.5, 1.5, 2.0, 4.5].forEach(rate => {
            const V = buildState({
                personal: { liquidAssets: 100000, propertyGrowth: 3.0 },
                home: { active: true, price: 300000, rate, renoCost: 0 }
            });
            const matrix = Engine.calculateSensitivityMatrix(V);
            const centers = matrix.rows.flat().filter(c => c.isCenter);
            expect(centers.length).toBe(1);
            expect(matrix.yLabels).toContain(`${rate.toFixed(1)}%`);
        });
    });

    test('M5: BuyStrategy records excess lodger income tax in breakdown.tax', () => {
        const input = buildState({
            personal: { liquidAssets: 100000, taxBand: 'higher' },
            home: { active: true, price: 300000, renoCost: 0, lodger: { active: true, income: 1000, years: 2 } }
        });
        const res = Engine.simulateStrategies(input);
        // (£12,000 - £7,500) * 40% = £1,800/yr
        expect(res.stratC.breakdown.tax[0]).toBeCloseTo(1800, 2);
        expect(res.stratC.breakdown.tax[1]).toBeCloseTo(3600, 2);
        expect(res.stratC.breakdown.tax[2]).toBeCloseTo(3600, 2);
    });

    test('M6: sub-penny shortfall residuals clamp to 0', () => {
        const strat = new Engine.RentStrategy('Clamp', {
            taxBand: 'higher', liquidAssets: 0, isaBalance: 0, monthlySavings: 0, stockGrowth: 0, propertyGrowth: 0, rent: { current: 0, inflation: 0 }
        });
        strat.unfundedShortfall = 100;
        strat.invest(99.995, 1.0, '2026/27');
        expect(strat.unfundedShortfall).toBe(0);

        strat.recordYear(0, 0, 0, 0, {}, 0.004);
        expect(strat.coShortfallHistory[0]).toBe(0);
    });
});