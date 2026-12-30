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
const { calculatorLogic } = require('./app');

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

    test('UTF-8 share link round-trips cleanly and falls back to URL update without alert', async () => {
        jest.useFakeTimers();
        try {
            app.i.settings.taxYear = '2027/28';
            app.i.personal.budgetGrowth = 2.5;
            app.i.personal.customNote = 'Café £500 🏡';

            await app.copyLink();
            expect(app.shareStatus).toBe('copied');
            expect(global.navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
            const copiedUrl = global.navigator.clipboard.writeText.mock.calls[0][0];
            expect(global.alert).not.toHaveBeenCalled();

            // Fallback path when clipboard rejects
            global.navigator.clipboard.writeText.mockRejectedValueOnce(new Error('denied'));
            await app.copyLink();
            expect(app.shareStatus).toBe('url-updated');
            expect(global.window.history.replaceState).toHaveBeenCalledTimes(1);
            expect(global.alert).not.toHaveBeenCalled();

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
            expect(restored.i.personal.customNote).toBe('Café £500 🏡');
        } finally {
            jest.useRealTimers();
        }
    });

    test('audit.js reflects exact APY formula, 2027/28 Section 24 rates, and BTL SDLT basis', () => {
        const invItem = app.auditData.find(x => x.id === 'investment');
        expect(invItem.formula).toContain('(1 + Annual_Rate)^(1/12)');
        expect(app.getProof(invItem)).toContain('APY');

        app.i.settings.taxYear = '2027/28';
        app.i.personal.taxBand = 'higher';
        app.i.btl.active = true;
        app.i.btl.wrappers.company = false;
        app.i.btl.wrappers.personal = true;
        const btlItem = app.auditData.find(x => x.id === 'strat_btl');
        const btlProof = app.getProof(btlItem);
        expect(btlProof).toContain('2027/28');
        expect(btlProof).toContain('44%');
        expect(btlProof).toContain('24%');

        const cgtItem = app.auditData.find(x => x.id === 'cgt');
        expect(app.getProof(cgtItem)).toContain('BTL acquisition cost basis includes purchase price, buying fees, and SDLT');
    });
});
