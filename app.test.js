// Mock Browser Environment
global.Engine = require('./engine');
global.window = {
    location: { search: '' },
    AuditLogic: require('./audit'),
    addEventListener: jest.fn()
};
global.document = {
    addEventListener: jest.fn()
};
global.localStorage = {
    getItem: jest.fn(),
    setItem: jest.fn()
};
global.Alpine = {
    data: jest.fn(),
    directive: jest.fn()
};

// Import App Logic
const { calculatorLogic, encodeBase64Utf8, decodeBase64Utf8 } = require('./app');

describe('App Controller Logic (app.js)', () => {
    let app;

    beforeEach(() => {
        // Reset App State
        app = calculatorLogic();
        
        // Mock Alpine's $watch magic
        app.$watch = jest.fn((prop, callback) => {
            // Store watcher if needed, or manually trigger in tests
        });
        
        // Mock Chart update (as no Canvas in Node)
        app.updateCharts = jest.fn();
        app.calculateMatrixDebounced = jest.fn();
    });

    test('Initialization: Loads Default Values', () => {
        expect(app.i.personal.liquidAssets).toBe(45000);
        expect(app.i.home.price).toBe(300000);
        expect(app.i.settings.valuationMode).toBe('liquid');
    });

    test('Presets: London Preset applies correct values', () => {
        app.applyPreset('london');
        expect(app.i.home.price).toBe(550000);
        expect(app.i.personal.rent.current).toBe(2200);
        expect(app.i.personal.liquidAssets).toBe(150000);
        expect(app.i.home.postWorkValue).toBe(550000);
        expect(app.i.home.buyingCost).toBe(5000);
        expect(app.i.home.buyingCostDirty).toBe(true);
    });

    test('Presets: Nomad Preset disables Home Buying', () => {
        app.applyPreset('nomad');
        expect(app.i.home.active).toBe(false);
        expect(app.i.personal.stockGrowth).toBe(8.0);
    });

    test('Default state and all presets are affordable with zero errors', () => {
        expect(app.errors).toEqual([]);
        expect(app.i.home.depositPct).toBe(10);

        ['nomad', 'london', 'starter', 'landlord'].forEach(preset => {
            app.applyPreset(preset);
            expect(app.errors).toEqual([]);
        });
    });

    test('London Pro preserves monthlySavings and buyingCost when Budget Lock watchers are active', () => {
        const watchers = {};
        app.$watch = jest.fn((prop, cb) => { watchers[prop] = cb; });
        app.$nextTick = (cb) => cb();
        app.init();

        const oldRent = app.i.personal.rent.current;
        const oldPrice = app.i.home.price;
        app.applyPreset('london');

        // Simulate watchers firing as Alpine would after setting this.i
        watchers['i.personal.rent.current'](app.i.personal.rent.current, oldRent);
        watchers['i.home.price'](app.i.home.price, oldPrice);

        expect(app.i.personal.monthlySavings).toBe(1500);
        expect(app.i.home.buyingCost).toBe(5000);
        expect(app.lockedTotal).toBe(3700);
        expect(app.errors).toEqual([]);
    });

    test('Audit Logic: Generates Proof for SDLT with +5% surcharge and England & NI label', () => {
        // Setup State
        app.i.home.price = 500000;
        app.i.personal.isFTB = true;
        
        // Find SDLT item
        const item = app.auditData.find(x => x.id === 'sdlt');
        expect(item).toBeDefined();
        expect(item.formula).toContain('+ 5% Surcharge');
        expect(item.formula).toContain('England & NI');
        
        const proof = app.getProof(item);
        
        // Expect specific text
        expect(proof).toContain('£500,000');
        expect(proof).toContain('First Time Buyer Relief Applied'); 
    });

    test('Audit Logic: CGT proof uses 18%/24% for both property and shares (no 10%/20%)', () => {
        const item = app.auditData.find(x => x.id === 'cgt');
        expect(item).toBeDefined();
        const proof = app.getProof(item);
        expect(proof).toContain('18%');
        expect(proof).toContain('24%');
        expect(proof).toContain('2026/27');
        expect(proof).not.toContain('10%');
        expect(proof).not.toContain('20%');
    });

    test('Audit Logic: 0% mortgage rate produces valid payment instead of NaN', () => {
        app.i.home.active = true;
        app.i.home.price = 360000;
        app.i.home.depositPct = 0;
        app.i.home.rate = 0;
        app.i.home.term = 30;
        const buyItem = app.auditData.find(x => x.id === 'strat_buy');
        const buyProof = app.getProof(buyItem);
        expect(buyProof).toContain('£1,000.00');
        expect(buyProof).not.toContain('NaN');

        app.i.btl.active = true;
        app.i.btl.price = 360000;
        app.i.btl.depositPct = 0;
        app.i.btl.rateCompany = 0;
        app.i.btl.mortgageType = 'repayment';
        app.i.btl.term = 30;
        const btlItem = app.auditData.find(x => x.id === 'strat_btl');
        const btlProof = app.getProof(btlItem);
        expect(btlProof).toContain('£1,000.00');
        expect(btlProof).not.toContain('NaN');
    });

    test('Audit Logic: Handles Invalid Item gracefully', () => {
        const proof = app.getProof(null);
        expect(proof).toBe('');
    });
    
    test('Cash Flow Analysis: Generates Year 1 Breakdown', () => {
        app.i.home.active = true;
        app.i.personal.liquidAssets = 100000; // Ensure enough cash for deposit
        app.calculate(); // Generate results
        
        const flows = app.getYear1CashFlows();
        expect(flows.length).toBeGreaterThanOrEqual(2); // Rent vs Buy
        
        const rentFlow = flows.find(f => f.type === 'Rent');
        expect(rentFlow.cost).toBe(app.i.personal.rent.current);
    });

    test('Inspector Rent card displays Exit Tax (non-negative) rather than negative Equity', () => {
        app.valuationMode = 'liquid';
        app.calculate();
        const rentCard = app.inspectorData.find(c => c.code === 'A');
        expect(rentCard).toBeDefined();
        expect(rentCard.equityLabel).toBe('📉 Exit Tax');
        expect(rentCard.equityVal).toBeGreaterThanOrEqual(0);
    });

    test('Narrative Generation: Produces accurate rental-income text and avoids inverted message', () => {
        app.calculate();
        const html = app.narrativeHTML;
        expect(typeof html).toBe('string');
        expect(html.length).toBeGreaterThan(10);
        expect(html).toContain('Year 10'); // Default inspectorYear

        // Plain Buy Home wins scenario (no lodger, no BTL) must NOT claim rental income earned
        app.i.personal.liquidAssets = 150000;
        app.i.personal.propertyGrowth = 6.0;
        app.i.personal.stockGrowth = 4.0;
        app.i.home.active = true;
        app.i.home.lodger.active = false;
        app.i.btl.active = false;
        app.calculate();
        expect(app.narrativeHTML).not.toContain('earned rental income');
        expect(app.narrativeHTML).not.toContain('earned BTL rental income');
        expect(app.narrativeHTML).not.toContain('lodger income');

        // Smart Starter (Lodger wins) mentions lodger income
        app.applyPreset('starter');
        app.i.personal.propertyGrowth = 5.0;
        app.i.personal.stockGrowth = 4.0;
        app.calculate();
        expect(app.narrativeHTML).toContain('lodger income');
    });

    test('miniResult excludes disabled Lodger strategy', () => {
        app.i.personal.liquidAssets = 100000;
        app.i.home.active = true;
        app.i.home.lodger.active = false;
        app.i.btl.active = false;
        app.calculate();
        const res = app.miniResult;
        expect(res).not.toBeNull();
        expect(res.winnerName).not.toBe('Lodger');
    });

    test('errors getter surfaces ISA > liquidAssets, unaffordable BTL, and unaffordable Home + BTL combo', () => {
        app.i.personal.liquidAssets = 50000;
        app.i.personal.isaBalance = 60000;
        expect(app.errors.some(e => e.includes('ISA balance'))).toBe(true);

        app.i.personal.isaBalance = 10000;
        app.i.home.active = false;
        app.i.btl.active = true;
        app.i.btl.price = 300000;
        app.i.btl.depositPct = 25;
        expect(app.errors.some(e => e.includes('Insufficient funds for BTL'))).toBe(true);

        app.i.personal.liquidAssets = 100000; // Covers Home (£33k) or BTL (£98k) alone, not both (£131k)
        app.i.home.active = true;
        app.i.btl.wrappers.company = true;
        expect(app.errors.some(e => e.includes('Home + BTL combo'))).toBe(true);
    });

    test('calculateMatrix clears matrix when home buying is disabled (Digital Nomad)', () => {
        app.calculate();
        app.calculateMatrix();
        expect(app.matrix).not.toBeNull();

        app.applyPreset('nomad');
        app.calculate();
        app.calculateMatrix();
        expect(app.matrix).toBeNull();
    });
});

describe('Phase 2 UI & Audit Tests', () => {
    let app;

    beforeEach(() => {
        global.window.location = { href: 'https://example.com/', search: '', toString: () => 'https://example.com/' };
        global.window.history = { replaceState: jest.fn() };
        global.alert = jest.fn();
        global.navigator = { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } };

        app = calculatorLogic();
        app.$watch = jest.fn();
        app.updateCharts = jest.fn();
        app.calculateMatrixDebounced = jest.fn();
    });

    test('taxConfig getter updates reactively when settings.taxYear changes', () => {
        expect(app.taxConfig.taxYear).toBe('2026/27');
        expect(app.taxConfig.bands.higher.propertyIncome).toBe(0.40);
        expect(app.taxConfig.section24ReliefRate).toBe(0.20);

        app.i.settings.taxYear = '2027/28';
        expect(app.taxConfig.taxYear).toBe('2027/28');
        expect(app.taxConfig.bands.higher.propertyIncome).toBe(0.44);
        expect(app.taxConfig.section24ReliefRate).toBe(0.24);
    });

    test('cashflowWarnings is empty on defaults and populates on budget exhaustion', () => {
        app.calculate();
        expect(app.cashflowWarnings).toEqual([]);

        app.i.home.active = false;
        app.i.personal.budgetGrowth = 0;
        app.i.personal.monthlySavings = 0;
        app.i.personal.liquidAssets = 1000;
        app.i.personal.isaBalance = 0;
        app.i.personal.rent.current = 2000;
        app.i.personal.rent.inflation = 5;
        app.simYears = 10;
        app.calculate();

        expect(app.cashflowWarnings.length).toBeGreaterThan(0);
        expect(app.cashflowWarnings[0]).toContain('Rent runs out of monthly budget in Year 2');
    });

    test('inspectorData exposes shortfall without distorting Rent Exit Tax', () => {
        app.i.home.active = false;
        app.i.personal.budgetGrowth = 0;
        app.i.personal.monthlySavings = 0;
        app.i.personal.liquidAssets = 1000;
        app.i.personal.isaBalance = 0;
        app.i.personal.rent.current = 2000;
        app.i.personal.rent.inflation = 5;
        app.simYears = 10;
        app.inspectorYear = 10;
        app.calculate();

        const rentCard = app.inspectorData.find(c => c.code === 'A');
        expect(rentCard).toBeDefined();
        expect(rentCard.shortfall).toBeGreaterThan(0);
        expect(rentCard.liq).toBe(0);
        expect(rentCard.equityLabel).toBe('📉 Exit Tax');
        expect(rentCard.equityVal).toBe(0);
    });

    test('UTF-8 Base64 helpers, legacy Latin-1 fallback, and share link round-trip without alert', async () => {
        jest.useFakeTimers();
        try {
            // Direct UTF-8 round-trip (non-ASCII + emoji)
            const sample = JSON.stringify({ note: 'Café £500 🏡' });
            expect(decodeBase64Utf8(encodeBase64Utf8(sample))).toBe(sample);
            // Legacy Latin-1 fallback (raw btoa of £ = 0xA3 is invalid UTF-8)
            const latin1 = '£500';
            expect(decodeBase64Utf8(btoa(latin1))).toBe(latin1);

            app.i.settings.taxYear = '2027/28';
            app.i.personal.budgetGrowth = 2.5;
            app.simYears = 25;
            app.valuationMode = 'gross';

            await app.copyLink();
            expect(app.shareStatus).toBe('copied');
            expect(global.navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
            const copiedUrl = global.navigator.clipboard.writeText.mock.calls[0][0];
            expect(global.alert).not.toHaveBeenCalled();

            // Fallback path when clipboard rejects (including replaceState failure handling)
            global.navigator.clipboard.writeText.mockRejectedValueOnce(new Error('denied'));
            await app.copyLink();
            expect(app.shareStatus).toBe('url-updated');
            expect(global.window.history.replaceState).toHaveBeenCalledTimes(1);
            expect(global.alert).not.toHaveBeenCalled();

            global.navigator.clipboard.writeText.mockRejectedValueOnce(new Error('denied'));
            global.window.history.replaceState.mockImplementationOnce(() => { throw new Error('SecurityError'); });
            await expect(app.copyLink()).resolves.toBeUndefined();
            expect(app.shareStatus).toBe('url-updated');

            // Restore in a fresh controller instance
            const parsedUrl = new URL(copiedUrl);
            global.window.location = { href: parsedUrl.href, search: parsedUrl.search, toString: () => parsedUrl.href };
            const restored = calculatorLogic();
            restored.$watch = jest.fn();
            restored.updateCharts = jest.fn();
            restored.calculateMatrixDebounced = jest.fn();
            restored.init();

            expect(restored.i.settings.taxYear).toBe('2027/28');
            expect(restored.i.personal.budgetGrowth).toBe(2.5);
            expect(restored.simYears).toBe(25);
            expect(restored.valuationMode).toBe('gross');
        } finally {
            jest.useRealTimers();
        }
    });

    test('H3: malicious ?data= share link payload is strictly sanitized against XSS', () => {
        const malicious = {
            i: {
                personal: {
                    budgetGrowth: '<img src=x onerror=alert(1)>',
                    taxBand: '<img src=x onerror=alert(2)>',
                    propertyGrowth: '<script>alert(3)</script>',
                    liquidAssets: 100000
                },
                home: { active: true, price: 300000, depositPct: 10 },
                settings: { taxYear: '<svg onload=alert(4)>' }
            },
            view: {
                simYears: '999<img src=x>',
                inspectorYear: '<img src=x onerror=alert(5)>',
                valuationMode: 'invalid'
            }
        };
        const b64 = encodeBase64Utf8(JSON.stringify(malicious));
        const url = `https://example.com/?data=${encodeURIComponent(b64)}`;
        global.window.location = { href: url, search: `?data=${encodeURIComponent(b64)}`, toString: () => url };

        const restored = calculatorLogic();
        restored.$watch = jest.fn();
        restored.updateCharts = jest.fn();
        restored.calculateMatrixDebounced = jest.fn();
        restored.init();
        restored.calculate();

        expect(restored.i.personal.budgetGrowth).toBe(3.0);
        expect(restored.i.personal.taxBand).toBe('higher');
        expect(restored.i.personal.propertyGrowth).toBe(3.0);
        expect(restored.i.settings.taxYear).toBe('2026/27');
        expect(restored.simYears).toBe(10);
        expect(restored.inspectorYear).toBe(10);
        expect(restored.valuationMode).toBe('liquid');

        const rentAudit = restored.getProof(restored.auditData.find(x => x.id === 'strat_rent'));
        const cgtAudit = restored.getProof(restored.auditData.find(x => x.id === 'cgt'));
        [rentAudit, cgtAudit, restored.headlineHTML, restored.narrativeHTML].forEach(html => {
            expect(html).not.toContain('<img');
            expect(html).not.toContain('<script');
            expect(html).not.toContain('<svg');
        });
    });

    test('M1, M3 & M6: formats small shortfalls & negative currency, surfaces Ltd Co deficits and recovered shortfalls, and preserves taxYear across presets', () => {
        expect(app.formatShortfall(200)).toBe('£200');
        expect(app.formatShortfall(1500)).toBe('£2k');
        expect(app.formatCurrencyK(-1933000)).toBe('-£1,933k');
        expect(app.formatCurrencyK(45000)).toBe('£45k');

        // M6: applyPreset preserves taxYear
        app.i.settings.taxYear = '2027/28';
        app.applyPreset('landlord');
        expect(app.i.settings.taxYear).toBe('2027/28');

        // M1: Ltd Co cashflow-negative repayment BTL triggers company deficit warning and inspector field
        app.i.home.active = false;
        app.i.personal.liquidAssets = 120000;
        app.i.personal.monthlySavings = 0;
        app.i.personal.rent.current = 0;
        app.i.personal.budgetGrowth = 0;
        app.i.btl.active = true;
        app.i.btl.price = 250000;
        app.i.btl.depositPct = 25;
        app.i.btl.mortgageType = 'repayment';
        app.i.btl.rateCompany = 7.0;
        app.i.btl.rentYield = 4.0;
        app.i.btl.wrappers = { company: true, personal: false };
        app.simYears = 10;
        app.inspectorYear = 10;
        app.calculate();

        expect(app.cashflowWarnings.some(w => w.includes('BTL (Ltd Co) company cashflow turns negative'))).toBe(true);
        const coCard = app.inspectorData.find(c => c.code === 'D');
        expect(coCard).toBeDefined();
        expect(coCard.coShortfall).toBeGreaterThan(0);

        // H1: recovered personal shortfall warns cleanly with peaked/repaid copy & Buy Home identity holds
        app.i.btl.active = false;
        app.i.home.active = true;
        app.i.home.price = 300000;
        app.i.home.depositPct = 10;
        app.i.home.term = 25;
        app.i.home.rate = 5.0;
        app.i.home.repairRate = 1.0;
        app.i.home.serviceCharge = 0;
        app.i.home.buyingCost = 2000;
        app.i.home.renoCost = 0;
        app.i.home.lodger.active = false;
        app.i.personal.liquidAssets = 35000;
        app.i.personal.isaBalance = 0;
        app.i.personal.monthlySavings = 0;
        app.i.personal.rent.current = 1400;
        app.i.personal.rent.inflation = 3;
        app.i.personal.budgetGrowth = 3;
        app.simYears = 40;
        app.inspectorYear = 10;
        app.calculate();

        expect(app.cashflowWarnings.some(w => w.includes('later repaid by Year 40'))).toBe(true);
        const buyCard = app.inspectorData.find(c => c.code === 'B');
        expect(buyCard.liq + buyCard.equityVal - buyCard.shortfall).toBeCloseTo(buyCard.nw, 2);
    });

    test('audit.js reflects exact APY, 2027/28 Section 24 cap note, 0.0% Corp Tax on loss, cleared budgetGrowth, and BTL SDLT basis', () => {
        const invItem = app.auditData.find(x => x.id === 'investment');
        expect(invItem.formula).toContain('(1 + Annual_Rate)^(1/12)');
        expect(app.getProof(invItem)).toContain('APY');

        // Cleared budgetGrowth input must not render null%
        app.i.personal.budgetGrowth = null;
        const rentProof = app.getProof(app.auditData.find(x => x.id === 'strat_rent'));
        expect(rentProof).not.toContain('null%');
        expect(rentProof).toContain(`${app.i.personal.rent.inflation}%`);

        // Personal BTL under 2027/28 with interest > taxableProfit shows s.274AA cap note
        app.i.settings.taxYear = '2027/28';
        app.i.personal.taxBand = 'higher';
        app.i.btl.active = true;
        app.i.btl.price = 200000;
        app.i.btl.depositPct = 25;
        app.i.btl.ratePersonal = 6.0;
        app.i.btl.rentYield = 5.0;
        app.i.btl.repairRate = 0.5;
        app.i.btl.serviceCharge = 1500;
        app.i.btl.wrappers.company = false;
        app.i.btl.wrappers.personal = true;
        const btlItem = app.auditData.find(x => x.id === 'strat_btl');
        const btlProof = app.getProof(btlItem);
        expect(btlProof).toContain('2027/28');
        expect(btlProof).toContain('44%');
        expect(btlProof).toContain('24%');
        expect(btlProof).toContain('capped at property profit');

        // Company BTL making <= 0 profit shows effective 0.0%, not 19.0%
        app.i.btl.wrappers.company = true;
        app.i.btl.rateCompany = 8.0;
        const coLossProof = app.getProof(btlItem);
        expect(coLossProof).toContain('effective 0.0%');

        const cgtItem = app.auditData.find(x => x.id === 'cgt');
        expect(app.getProof(cgtItem)).toContain('BTL acquisition cost basis includes purchase price, buying fees, and SDLT');
    });
});

describe('Post-Merge Review UI & Audit Fixes', () => {
    let app;

    beforeEach(() => {
        global.window.location = { href: 'https://example.com/', search: '', toString: () => 'https://example.com/' };
        global.window.history = { replaceState: jest.fn() };
        app = calculatorLogic();
        app.$watch = jest.fn();
        app.updateCharts = jest.fn();
        app.calculateMatrixDebounced = jest.fn();
    });

    test('H3 & Digital Nomad: unaffordable BTL avoids £Infinityk and sole Rent uses neutral copy', () => {
        // Default £45k liquid assets, Home OFF, BTL ON (needs £65k)
        app.i.home.active = false;
        app.i.btl.active = true;
        app.calculate();
        expect(app.headlineHTML).toContain('Renting is the only option');
        expect(app.headlineHTML).not.toContain('Infinity');

        // Digital Nomad (both Home & BTL OFF)
        app.applyPreset('nomad');
        app.calculate();
        expect(app.headlineHTML).toContain('Rent & Invest Projection');
        expect(app.headlineHTML).not.toContain('wealthier than buying');
        expect(app.miniResult.diffPrefix).toBe('');
        expect(app.miniResult.diffLabel).toBe('Year 10 net worth');
    });

    test('M1: negative currency formatting avoids £-0k and £-X across app.js and audit.js', () => {
        expect(app.formatCurrencyK(-200)).toBe('£0k');
        expect(app.formatCurrencyK(-1933000)).toBe('-£1,933k');
        expect(app.formatCurrency(-62)).toBe('-£62');
        expect(app.formatCurrency(-0.2)).toBe('£0');

        // 40y Rent shortfall formats tableData and narrativeHTML with -£
        app.i.home.active = false;
        app.i.personal.liquidAssets = 5000;
        app.i.personal.isaBalance = 0;
        app.i.personal.monthlySavings = 0;
        app.i.personal.rent.current = 2000;
        app.i.personal.rent.inflation = 5;
        app.i.personal.budgetGrowth = 0;
        app.simYears = 40;
        app.inspectorYear = 40;
        app.calculate();

        const rentRow = app.tableData.find(r => r.name === 'Rent');
        expect(rentRow.cells[5].val).toMatch(/^-£/);
        expect(app.narrativeHTML).not.toContain('£-');

        // Default BTL cashflow is negative (-£62.50/mo) and must render -£62.50, not £-62.50
        const btlApp = calculatorLogic();
        btlApp.i.btl.active = true;
        const btlProof = btlApp.getProof(btlApp.auditData.find(x => x.id === 'strat_btl'));
        expect(btlProof).not.toContain('£-');
        expect(btlProof).toContain('-£62.50');
    });

    test('M3 & legacy URL: view.simYears < 10 clamps missing inspectorYear and legacy URL syncs valuationMode', () => {
        const shortUrl = encodeBase64Utf8(JSON.stringify({ i: { personal: { liquidAssets: 50000 } }, view: { simYears: 5 } }));
        global.window.location = { href: `https://example.com/?data=${encodeURIComponent(shortUrl)}`, search: `?data=${encodeURIComponent(shortUrl)}`, toString: () => `https://example.com/` };
        const a1 = calculatorLogic();
        a1.$watch = jest.fn();
        a1.updateCharts = jest.fn();
        a1.calculateMatrixDebounced = jest.fn();
        a1.init();
        expect(a1.simYears).toBe(5);
        expect(a1.inspectorYear).toBe(5);

        const legacy = encodeBase64Utf8(JSON.stringify({ personal: { liquidAssets: 60000 }, settings: { valuationMode: 'gross' } }));
        global.window.location = { href: `https://example.com/?data=${encodeURIComponent(legacy)}`, search: `?data=${encodeURIComponent(legacy)}`, toString: () => `https://example.com/` };
        const a2 = calculatorLogic();
        a2.$watch = jest.fn();
        a2.updateCharts = jest.fn();
        a2.calculateMatrixDebounced = jest.fn();
        a2.init();
        expect(a2.valuationMode).toBe('gross');
    });

    test('M4: breakEven respects valuationMode and guards unaffordable Buy Home', () => {
        app.i.personal.liquidAssets = 10000; // Unaffordable Home
        app.calculate();
        expect(app.breakEven).toBeNull();

        // Synthetic check ensuring valuationMode is consulted directly
        app.results = {
            possibleB: true,
            stratA: { netWorth: [100, 100], netWorthLiquid: [100, 100] },
            stratB: { netWorth: [120, 130], netWorthLiquid: [80, 90] }
        };
        app.simYears = 2;
        app.valuationMode = 'liquid';
        expect(app.breakEven).toBeNull();
        app.valuationMode = 'gross';
        expect(app.breakEven).toBe(1);
    });

    test('M5 & M6: getYear1CashFlows parity, btlStats.debt, audit wrappers/overpay, and >= 1 warning threshold', () => {
        app.i.personal.liquidAssets = 150000;
        app.i.personal.taxBand = 'higher';
        app.i.settings.taxYear = '2027/28';
        app.i.home.active = true;
        app.i.home.price = 300000;
        app.i.home.renoCost = 20000;
        app.i.home.postWorkValue = 360000;
        app.i.home.overpayment = 200;
        app.i.home.lodger.active = true;
        app.i.home.lodger.income = 1000;
        app.i.home.lodger.years = 2;
        app.calculate();

        const flows = app.getYear1CashFlows();
        const buyFlow = flows.find(f => f.n === 'Buy Home');
        const lodgerFlow = flows.find(f => f.n === 'Buy + Lodger');
        const expectedMaint = (360000 * (app.i.home.repairRate / 100) / 12) + (app.i.home.serviceCharge / 12);
        const expectedMort = app.homeStats.mortgage + 200;
        expect(buyFlow.cost).toBeCloseTo(expectedMaint + expectedMort, 2);
        // 2027/28 Higher propertyIncome rate is 44% on (£1,000 - £625) = £165 tax -> £835 net lodger
        expect(buyFlow.cost - lodgerFlow.cost).toBeCloseTo(835, 2);

        app.i.home.lodger.years = 0;
        const lodgerZeroYr = app.getYear1CashFlows().find(f => f.n === 'Buy + Lodger');
        expect(lodgerZeroYr.cost).toBeCloseTo(buyFlow.cost, 2);

        // btlStats includes debt
        app.i.btl.active = true;
        app.i.btl.price = 200000;
        app.i.btl.depositPct = 25;
        expect(app.btlStats.debt).toBe(150000);

        // audit.js strat_buy includes overpayment and strat_btl handles no wrapper selected
        const buyProof = app.getProof(app.auditData.find(x => x.id === 'strat_buy'));
        expect(buyProof).toContain('Overpayment');

        app.i.btl.wrappers = { company: false, personal: false };
        const noWrapProof = app.getProof(app.auditData.find(x => x.id === 'strat_btl'));
        expect(noWrapProof).toContain('No Buy-to-Let ownership wrapper is selected');

        // M6: sub-£1 shortfall residual produces no warning banner
        app.simYears = 1;
        app.results = {
            possibleB: false, possibleD: false, possibleE: false, possibleF: false,
            stratA: { shortfallHistory: [0.5], peakShortfallHistory: [0.5], coShortfallHistory: [0.4], peakCoShortfallHistory: [0.4], firstShortfallYear: 1, firstCoShortfallYear: 1 }
        };
        expect(app.cashflowWarnings).toEqual([]);
    });
});

describe('Phase 3: Mobile Tabs, Strategy Scout Wizard & Scenario Snapshots', () => {
    let app;
    let store;

    beforeEach(() => {
        store = {};
        global.localStorage = {
            getItem: jest.fn((k) => (k in store ? store[k] : null)),
            setItem: jest.fn((k, v) => { store[k] = String(v); }),
            removeItem: jest.fn((k) => { delete store[k]; })
        };
        global.window.location = { href: 'https://example.com/', search: '', toString: () => 'https://example.com/' };
        global.window.history = { replaceState: jest.fn() };
        app = calculatorLogic();
        app.$watch = jest.fn();
        app.updateCharts = jest.fn();
        app.calculateMatrixDebounced = jest.fn();
    });

    test('mobileTab defaults to results and scrollToCharts switches back from inputs', () => {
        expect(app.mobileTab).toBe('results');

        app.setMobileTab('inputs');
        expect(app.mobileTab).toBe('inputs');

        const mockScroll = jest.fn();
        global.document.getElementById = jest.fn(() => ({ scrollIntoView: mockScroll }));
        app.scrollToCharts();
        expect(app.mobileTab).toBe('results');
        expect(mockScroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });

        app.setMobileTab('results');
        expect(app.updateCharts).toHaveBeenCalled();
    });

    test('inspectorData and miniResult use unified Chart.js strategy colors and full names', () => {
        app.i.personal.liquidAssets = 200000;
        app.i.home.active = true;
        app.i.home.lodger.active = true;
        app.i.btl.active = true;
        app.i.btl.wrappers = { company: true, personal: true };
        app.calculate();

        const cards = app.inspectorData;
        expect(cards.find(c => c.code === 'A').accentColor).toBe('#94a3b8');
        expect(cards.find(c => c.code === 'B').accentColor).toBe('#3b82f6');
        expect(cards.find(c => c.code === 'C').accentColor).toBe('#10b981');
        expect(cards.find(c => c.code === 'C').name).toBe('Buy Home + Lodger');
        expect(cards.find(c => c.code === 'D').accentColor).toBe('#8b5cf6');
        expect(cards.find(c => c.code === 'D').name).toBe('BTL (Ltd Co)');
        expect(cards.find(c => c.code === 'E').accentColor).toBe('#f97316');
        expect(cards.find(c => c.code === 'E').name).toBe('BTL (Personal)');
        expect(cards.find(c => c.code === 'F').accentColor).toBe('#eab308');
    });

    test('Strategy Scout Wizard stays non-blocking on load, branches cleanly, and uses watcher-safe applyState', () => {
        const watchers = {};
        app.$watch = jest.fn((prop, cb) => { watchers[prop] = cb; });
        app.$nextTick = (cb) => cb();
        app.init();

        // Must NOT auto-open blocking modal on fresh load; shows dismissible CTA banner instead
        expect(app.wizardOpen).toBe(false);
        expect(app.showScoutBanner).toBe(true);

        app.dismissScoutBanner();
        expect(app.showScoutBanner).toBe(false);
        expect(store.rentVsBuyScoutDismissed_v1).toBe('1');

        // Walk through 4-step wizard with BTL "maybe" + "both" + "averages" + ISA clamping
        app.openWizard();
        expect(app.wizardOpen).toBe(true);
        expect(app.wizardStep).toBe(1);

        app.wizard.rentCurrent = 1800;
        app.wizard.monthlySavings = 1200;
        app.wizard.liquidAssets = 100000;
        app.wizard.isaBalance = 150000; // Exceeds liquidAssets -> must be clamped

        app.wizardNext();
        expect(app.wizardStep).toBe(2);
        app.wizard.buyHome = true;
        app.wizard.homePrice = 400000;
        app.wizard.homeDepositPct = 15;
        app.wizard.hasLodger = true;
        app.wizard.lodgerIncome = 625;

        app.wizardNext();
        expect(app.wizardStep).toBe(3);
        app.wizard.btlInterest = 'maybe';
        app.wizard.btlWrapper = 'both';
        app.wizard.btlPrice = 220000;
        app.wizard.btlDepositPct = 25;

        app.wizardNext();
        expect(app.wizardStep).toBe(4);
        app.wizard.stockGrowth = 11.0;
        app.setWizardMarketMode('averages'); // Resets to UK averages 7/3/3/3
        expect(app.wizard.stockGrowth).toBe(7.0);
        expect(app.wizard.propertyGrowth).toBe(3.0);
        app.wizard.taxBand = 'additional';
        app.wizard.taxYear = '2027/28';

        app.wizardBack();
        expect(app.wizardStep).toBe(3);
        app.wizardNext();
        expect(app.wizardStep).toBe(4);

        app.setMobileTab('inputs');
        app.completeWizard();

        expect(app.wizardOpen).toBe(false);
        expect(app.mobileTab).toBe('results');
        expect(app.i.personal.rent.current).toBe(1800);
        expect(app.i.personal.monthlySavings).toBe(1200);
        expect(app.i.personal.isaBalance).toBe(100000);
        expect(app.i.home.active).toBe(true);
        expect(app.i.home.price).toBe(400000);
        expect(app.i.home.lodger.active).toBe(true);
        expect(app.i.btl.active).toBe(true);
        expect(app.i.btl.wrappers).toEqual({ company: true, personal: true });
        expect(app.i.personal.stockGrowth).toBe(7.0);
        expect(app.i.personal.taxBand).toBe('additional');
        expect(app.i.settings.taxYear).toBe('2027/28');
        expect(app.lockedTotal).toBe(3000);
    });

    test('Scenario Snapshots: save, compare delta after edits, load back, clear, and sanitize corrupted storage', () => {
        app.calculate();
        expect(app.snapshot).toBeNull();
        expect(app.snapshotComparison).toBeNull();

        app.snapshotLabelInput = '  Baseline 10%  ';
        app.saveSnapshot();
        expect(app.snapshot).not.toBeNull();
        expect(app.snapshot.label).toBe('Baseline 10%');
        expect(app.snapshotSaveOpen).toBe(false);
        expect(store.rentVsBuySnapshot_v1).toBeDefined();

        // Identical inputs => delta is £0k
        const same = app.snapshotComparison;
        expect(same.label).toBe('Baseline 10%');
        expect(same.diffFormatted).toBe('£0k');

        // Change stock growth so current differs from snapshot
        app.i.personal.stockGrowth = 10.0;
        app.calculate();
        const changed = app.snapshotComparison;
        expect(Math.abs(changed.diff)).toBeGreaterThan(1000);

        // Load restores saved inputs
        app.loadSnapshot();
        expect(app.i.personal.stockGrowth).toBe(7.0);

        // Clear removes snapshot from memory and storage
        app.clearSnapshot();
        expect(app.snapshot).toBeNull();
        expect(store.rentVsBuySnapshot_v1).toBeUndefined();

        // Malicious / malformed persisted snapshot is strictly sanitized on init
        store.rentVsBuySnapshot_v1 = JSON.stringify({
            label: '   My <script>alert(1)</script> Snapshot With A Very Long Label Name Beyond Forty Chars   ',
            strategyCode: 'INVALID',
            i: {
                personal: { taxBand: '<img src=x>', liquidAssets: -500 },
                settings: { taxYear: '1999/00' }
            },
            view: { simYears: 999, valuationMode: 'fake' }
        });
        const fresh = calculatorLogic();
        fresh.$watch = jest.fn();
        fresh.updateCharts = jest.fn();
        fresh.calculateMatrixDebounced = jest.fn();
        fresh.init();
        expect(fresh.snapshot.strategyCode).toBe('A');
        expect(fresh.snapshot.label.length).toBeLessThanOrEqual(40);
        expect(fresh.snapshot.label).not.toContain('<');
        expect(fresh.snapshot.label).not.toContain('>');
        expect(fresh.snapshot.i.personal.taxBand).toBe('higher');
        expect(fresh.snapshot.i.personal.liquidAssets).toBe(0);
        expect(fresh.snapshot.i.settings.taxYear).toBe('2026/27');
        expect(fresh.snapshot.view.simYears).toBe(40);
        expect(fresh.snapshot.view.valuationMode).toBe('liquid');
    });

    test('init hides Scout banner when share link ?data= is present', () => {
        const b64 = encodeBase64Utf8(JSON.stringify({ i: { personal: { liquidAssets: 75000 } } }));
        global.window.location = { href: `https://example.com/?data=${encodeURIComponent(b64)}`, search: `?data=${encodeURIComponent(b64)}`, toString: () => 'https://example.com/' };
        const sharedApp = calculatorLogic();
        sharedApp.$watch = jest.fn();
        sharedApp.updateCharts = jest.fn();
        sharedApp.calculateMatrixDebounced = jest.fn();
        sharedApp.init();
        expect(sharedApp.showScoutBanner).toBe(false);
        expect(sharedApp.wizardOpen).toBe(false);
    });

    test('openWizard preserves custom marketMode when growth rates differ from UK averages', () => {
        app.openWizard();
        expect(app.wizard.marketMode).toBe('averages');

        app.i.personal.stockGrowth = 9.5;
        app.openWizard();
        expect(app.wizard.marketMode).toBe('custom');
        expect(app.wizard.stockGrowth).toBe(9.5);
    });

    test('snapshotComparison uses shared current inflation deflator when inflationAdjusted is enabled', () => {
        app.calculate();
        app.saveSnapshot('Nominal Baseline');
        const nominalSnap = app.snapshotComparison.snapshotVal;
        expect(nominalSnap).toBeGreaterThan(0);

        app.i.settings.inflationAdjusted = true;
        app.calculate();
        const realSnap3 = app.snapshotComparison.snapshotVal;
        expect(realSnap3).toBeLessThan(nominalSnap);

        app.i.personal.rent.inflation = 6.0;
        app.calculate();
        const realSnap6 = app.snapshotComparison.snapshotVal;
        expect(realSnap6).toBeLessThan(realSnap3);
    });

    test('save(), completeWizard(), and loadSnapshot() handle throwing localStorage cleanly, clear lodger, and restore view state', () => {
        // Save a snapshot with non-default view state first
        app.simYears = 25;
        app.inspectorYear = 25;
        app.valuationMode = 'gross';
        app.i.settings.inflationAdjusted = true;
        app.calculate();
        app.saveSnapshot('Saved 25y Gross');

        // Switch localStorage.setItem to throw (Safari Private Mode / full quota)
        global.localStorage.setItem = jest.fn(() => { throw new Error('QuotaExceededError'); });

        // completeWizard must still finish without throwing, close modal, switch tab, and clear lodger
        app.openWizard();
        app.wizard.buyHome = false;
        app.wizard.hasLodger = true;
        app.setMobileTab('inputs');
        expect(() => app.completeWizard()).not.toThrow();
        expect(app.wizardOpen).toBe(false);
        expect(app.mobileTab).toBe('results');
        expect(app.i.home.active).toBe(false);
        expect(app.i.home.lodger.active).toBe(false);

        // loadSnapshot must still finish without throwing and restore view + inflation state
        app.simYears = 10;
        app.valuationMode = 'liquid';
        app.i.settings.inflationAdjusted = false;
        expect(() => app.loadSnapshot()).not.toThrow();
        expect(app.simYears).toBe(25);
        expect(app.inspectorYear).toBe(25);
        expect(app.valuationMode).toBe('gross');
        expect(app.i.settings.inflationAdjusted).toBe(true);
    });
});

