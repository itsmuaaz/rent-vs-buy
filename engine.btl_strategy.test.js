const Engine = require('./engine');

describe('BTLStrategy', () => {
    test('should be defined', () => {
        expect(Engine.BTLStrategy).toBeDefined();
    });

    test('should simulate BTL Company logic', () => {
        const input = {
            personal: {
                taxBand: 'higher', // 40% income, 19% corp (via Engine.getTaxRates assumption)
                liquidAssets: 100000,
                isaBalance: 0,
                monthlySavings: 0,
                rent: { current: 0, inflation: 0 },
                stockGrowth: 0,
                propertyGrowth: 0,
                isFTB: false
            },
            home: { active: false },
            btl: { 
                active: true,
                price: 200000,
                depositPct: 25, // 50k deposit. Loan 150k.
                rentYield: 5.0, // 10k/year = 833.33/month
                repairRate: 0,
                serviceCharge: 0,
                buyingCost: 0,
                sellingCostPct: 0,
                term: 25,
                rateCompany: 5.0, // 5%. Interest = 150k * 5% = 7500/yr = 625/mo
                ratePersonal: 4.0,
                wrappers: { company: true, personal: false },
                mortgageType: 'interestOnly'
            },
            settings: {}
        };
        const rates = Engine.getTaxRates('higher'); // corp: 0.19

        const strategy = new Engine.BTLStrategy('BTL Co', input, 'company');
        
        // Initial State
        // Cash: 100k - 50k (deposit) - stamp (200k BTL stamp = ?)
        // Stamp on 200k (Additional/Company rate +3% or +5%?)
        // Rules: 0-125k 3%, 125-250 5%? (Depends on engine implementation).
        // Let's check engine logic later or accept whatever it is.
        // Assuming Engine.getAcquisitionCost works.
        
        // Simulate 1 Month
        // Rent Income: 833.33
        // Mortgage Interest: 625.00
        // Profit: 208.33
        // Corp Tax: 208.33 * 0.19 = 39.58
        // Net Profit: 168.75
        // Cash accumulation (coCash) should increase by Net Profit.
        
        strategy.simulateMonth(0, input, rates);
        
        // Verify Profit/Tax recording
        // We need to inspect internal state or call calculateExit
        
        // Check breakdown if accessible
        // strategy.cumulativeTax?
        
        // Let's assume we can access cumulative properties for testing or use calculateExit
        strategy.calculateExit(1, input, rates);
        
        // breakdown.rent tracks Personal Rent Paid (which is 0 in this input)
        expect(strategy.breakdown.rent[0]).toBe(0);
        
        expect(strategy.breakdown.interest[0]).toBeCloseTo(625.00, 1);
        expect(strategy.breakdown.tax[0]).toBeCloseTo(39.58, 1);
    });

    test('Company repayment BTL deducts scheduled principal from coCash (no double-counting)', () => {
        const input = {
            personal: {
                taxBand: 'higher',
                liquidAssets: 100000,
                isaBalance: 0,
                monthlySavings: 0,
                rent: { current: 0, inflation: 0 },
                stockGrowth: 0,
                propertyGrowth: 0,
                isFTB: false
            },
            home: { active: false },
            btl: {
                active: true,
                price: 200000,
                depositPct: 25,
                rentYield: 5.0,
                repairRate: 0,
                serviceCharge: 0,
                buyingCost: 0,
                sellingCostPct: 0,
                term: 25,
                rateCompany: 5.0,
                ratePersonal: 5.0,
                wrappers: { company: true, personal: false },
                mortgageType: 'repayment'
            },
            settings: {}
        };
        const rates = Engine.getTaxRates('higher');
        const strategy = new Engine.BTLStrategy('BTL Co Repay', input, 'company');

        const pmt = Engine.calculateMortgage(150000, 5.0, 25);
        const interest = 150000 * (5.0 / 1200);
        const scheduledPrincipal = pmt - interest;
        const rentIncome = (200000 * 0.05) / 12;
        const profit = rentIncome - interest;
        const tax = Math.max(0, profit * rates.corp);

        strategy.simulateMonth(0, input, rates);
        expect(strategy.coCash).toBeCloseTo(profit - tax - scheduledPrincipal, 2);
        expect(strategy.cumulativeFees).toBe(Engine.calculateStampDuty(200000, 'company', false));
    });

    test('Personal repayment BTL deducts full totalPaid from personal cash flow and honors 0 sellingCostPct', () => {
        const input = {
            personal: {
                taxBand: 'basic',
                liquidAssets: 100000,
                isaBalance: 0,
                monthlySavings: 2000,
                rent: { current: 0, inflation: 0 },
                stockGrowth: 0,
                propertyGrowth: 0,
                isFTB: false
            },
            home: { active: false },
            btl: {
                active: true,
                price: 200000,
                depositPct: 25,
                rentYield: 5.0,
                repairRate: 0,
                serviceCharge: 0,
                buyingCost: 0,
                sellingCostPct: 0,
                term: 25,
                rateCompany: 5.0,
                ratePersonal: 5.0,
                wrappers: { company: false, personal: true },
                mortgageType: 'repayment'
            },
            settings: {}
        };
        const rates = Engine.getTaxRates('basic');
        const strategy = new Engine.BTLStrategy('BTL Pers Repay', input, 'personal');
        const startCash = strategy.isa + strategy.gia;

        const pmt = Engine.calculateMortgage(150000, 5.0, 25);
        const interest = 150000 * (5.0 / 1200);
        const rentIncome = (200000 * 0.05) / 12;
        const tax = Math.max(0, rentIncome * rates.income - interest * Engine.TAX_CONFIG.section24ReliefRate);
        const expectedSurplus = 2000 + (rentIncome - pmt - tax);

        strategy.simulateMonth(0, input, rates);
        expect((strategy.isa + strategy.gia) - startCash).toBeCloseTo(expectedSurplus, 2);

        strategy.calculateExit(1, input, rates);
        // With 0 growth, 0 selling fee, and 0 property gain, liquid net worth equals gross net worth
        expect(strategy.netWorthLiquid[0]).toBeCloseTo(strategy.netWorth[0], 2);
    });

    test('includes BTL SDLT in propBasis and lowers exit CGT on appreciation', () => {
        const input = {
            personal: {
                taxBand: 'higher',
                liquidAssets: 200000,
                isaBalance: 0,
                monthlySavings: 0,
                rent: { current: 0, inflation: 0 },
                stockGrowth: 0,
                propertyGrowth: 0,
                isFTB: false
            },
            home: { active: false },
            btl: {
                active: true,
                price: 200000,
                depositPct: 25,
                rentYield: 5.0,
                repairRate: 0,
                serviceCharge: 0,
                buyingCost: 1500,
                sellingCostPct: 0,
                term: 25,
                rateCompany: 5.0,
                ratePersonal: 4.0,
                wrappers: { company: false, personal: true },
                mortgageType: 'interestOnly'
            },
            settings: { taxYear: '2026/27' }
        };

        const stamp = Engine.calculateStampDuty(200000, 'additional', false, '2026/27');
        const strategy = new Engine.BTLStrategy('BTL Basis', input, 'personal');
        expect(strategy.propBasis).toBe(200000 + 1500 + stamp);

        const rates = Engine.getTaxRates('higher', '2026/27');
        strategy.houseValue = 260000;
        strategy.calculateExit(1, input, rates);
        const gainWithSdlt = 260000 - strategy.propBasis;
        const expectedCgt = Math.max(0, gainWithSdlt - Engine.getTaxConfig('2026/27').cgtAllowance) * rates.cgt;
        expect(strategy.netWorth[0] - strategy.netWorthLiquid[0]).toBeCloseTo(expectedCgt, 2);
    });

    test('Ltd Co BTL includes SDLT in propBasis and applies marginal Corp Tax bands on monthly profit and exit', () => {
        const input = {
            personal: {
                taxBand: 'higher',
                liquidAssets: 500000,
                isaBalance: 0,
                monthlySavings: 0,
                rent: { current: 0, inflation: 0 },
                stockGrowth: 0,
                propertyGrowth: 0,
                isFTB: false
            },
            home: { active: false },
            btl: {
                active: true,
                price: 1200000,
                depositPct: 25,
                rentYield: 10.0, // £120k/yr gross -> £10k/mo
                repairRate: 0,
                serviceCharge: 0,
                buyingCost: 5000,
                sellingCostPct: 0,
                term: 25,
                rateCompany: 0, // £120k/yr profit (inside marginal band £50k–£250k)
                ratePersonal: 0,
                wrappers: { company: true, personal: false },
                mortgageType: 'interestOnly'
            },
            settings: { taxYear: '2026/27' }
        };

        const stamp = Engine.calculateStampDuty(1200000, 'company', false, '2026/27');
        const strategy = new Engine.BTLStrategy('BTL Co Marginal', input, 'company');
        expect(strategy.propBasis).toBe(1200000 + 5000 + stamp);

        const rates = Engine.getTaxRates('higher', '2026/27');
        for (let m = 0; m < 12; m++) {
            strategy.simulateMonth(m, input, rates);
        }
        // £120k annual profit -> Corp Tax = £28,050 (23.375%, strictly > 19% flat £22,800)
        expect(strategy.cumulativeTax).toBeCloseTo(Engine.calculateCorpTax(120000, '2026/27'), 2);
        expect(strategy.cumulativeTax).toBeGreaterThan(120000 * 0.19);

        // Exit gain £100k stacked on top of £120k annual profit -> £220k total inside marginal band
        strategy.houseValue = strategy.propBasis + 100000;
        strategy.calculateExit(1, input, rates);
        const expectedExitCorpTax = Engine.calculateCorpTax(220000, '2026/27') - Engine.calculateCorpTax(120000, '2026/27');
        const btlGross = (strategy.houseValue - strategy.debt) + strategy.coCash;
        const btlLiquid = ((strategy.houseValue - strategy.debt) - expectedExitCorpTax + strategy.coCash) * (1 - rates.div);
        expect(strategy.netWorth[0] - strategy.netWorthLiquid[0]).toBeCloseTo(btlGross - btlLiquid, 2);
    });
});
