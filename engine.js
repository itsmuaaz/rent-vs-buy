/**
 * @typedef {Object} TaxRates
 * @property {number} income - General Income Tax Rate
 * @property {number} propertyIncome - Property Income Tax Rate (Rent-a-Room excess, personal BTL)
 * @property {number} section24Relief - Section 24 finance cost tax credit rate
 * @property {number} cgt - Capital Gains Tax Rate
 * @property {number} div - Dividend Tax Rate
 * @property {number} corp - Small Profits Corporation Tax Rate
 */

/**
 * @typedef {Object} PersonalConfig
 * @property {string} taxBand - Tax band ('basic', 'higher', 'additional')
 * @property {number} liquidAssets - Total liquid assets (£)
 * @property {number} isaBalance - Amount held in ISA (£)
 * @property {number} monthlySavings - Monthly savings contribution (£)
 * @property {number} stockGrowth - Annual stock market growth (%)
 * @property {number} propertyGrowth - Annual property market growth (%)
 * @property {number} [budgetGrowth] - Annual monthly budget/wage growth (%)
 * @property {boolean} [isFTB] - First Time Buyer status
 * @property {Object} rent
 * @property {number} rent.current - Current monthly rent (£)
 * @property {number} rent.inflation - Annual rent inflation (%)
 */

/**
 * @typedef {Object} LodgerConfig
 * @property {boolean} active - Is lodger active?
 * @property {number} income - Monthly lodger income (£)
 * @property {number} years - Duration of lodger stay (years)
 */

/**
 * @typedef {Object} HomeConfig
 * @property {boolean} active - Is buying a home active?
 * @property {number} price - Property price (£)
 * @property {number} depositPct - Deposit percentage (%)
 * @property {number} rate - Mortgage interest rate (%)
 * @property {number} term - Mortgage term (years)
 * @property {number} serviceCharge - Annual service charge (£)
 * @property {number} repairRate - Annual maintenance rate (%)
 * @property {number} buyingCost - Buying fees (£)
 * @property {number} sellingCostPct - Selling fees (%)
 * @property {number} renoCost - Renovation cost (£)
 * @property {number} [postWorkValue] - Value after renovation (£)
 * @property {number} [overpayment] - Monthly overpayment (£)
 * @property {LodgerConfig} lodger - Lodger settings
 */

/**
 * @typedef {Object} WrapperConfig
 * @property {boolean} personal - Personal ownership
 * @property {boolean} company - Ltd Company ownership
 */

/**
 * @typedef {Object} BTLConfig
 * @property {boolean} active - Is BTL active?
 * @property {number} price - Property price (£)
 * @property {number} depositPct - Deposit percentage (%)
 * @property {number} rentYield - Annual rent yield (%)
 * @property {number} serviceCharge - Annual service charge (£)
 * @property {number} repairRate - Annual maintenance rate (%)
 * @property {number} buyingCost - Buying fees (£)
 * @property {number} sellingCostPct - Selling fees (%)
 * @property {string} mortgageType - 'interestOnly' or 'repayment'
 * @property {number} term - Mortgage term (years)
 * @property {number} ratePersonal - Interest rate for personal (%)
 * @property {number} rateCompany - Interest rate for company (%)
 * @property {WrapperConfig} wrappers - Ownership types enabled
 * @property {number} [overpayment] - Monthly overpayment (£)
 */

/**
 * @typedef {Object} SimulationInput
 * @property {PersonalConfig} personal
 * @property {HomeConfig} home
 * @property {BTLConfig} btl
 * @property {Object} settings
 * @property {string} [settings.taxYear]
 * @property {string} [settings.valuationMode]
 * @property {boolean} [settings.inflationAdjusted]
 * @property {boolean} [settings.stockCrash]
 * @property {boolean} [settings.propCrash]
 */

/**
 * @typedef {Object} StrategyResult
 * @property {string} name
 * @property {number[]} netWorth - Array of annual Net Worth (Gross)
 * @property {number[]} netWorthLiquid - Array of annual Net Worth (Liquid)
 * @property {number[]} liquidHistory - Array of liquid assets over time
 * @property {number[]} deadMoney - Array of cumulative sunk costs
 * @property {number[]} shortfallHistory - Active unfunded monthly cashflow deficits (net of repayments)
 * @property {number[]} peakShortfallHistory - Peak personal unfunded cashflow deficit reached up to each year
 * @property {number | null} firstShortfallYear - First year an unfunded personal cashflow shortfall occurred
 * @property {number[]} coShortfallHistory - Active Ltd Co negative cash balance magnitude (-coCash when < 0)
 * @property {number[]} peakCoShortfallHistory - Peak Ltd Co cash deficit reached up to each year
 * @property {number | null} firstCoShortfallYear - First year Ltd Co cashflow turned negative
 * @property {Object} breakdown
 * @property {number[]} breakdown.interest
 * @property {number[]} breakdown.maintenance
 * @property {number[]} breakdown.tax
 * @property {number[]} breakdown.rent
 * @property {number[]} breakdown.fees
 * @property {number[]} [totalInterest] - Alias for breakdown.interest (legacy)
 */

/**
 * @typedef {Object} SimulationResult
 * @property {StrategyResult} stratA - Rent & Invest
 * @property {StrategyResult} stratB - Buy Home
 * @property {StrategyResult} stratC - Buy + Lodger
 * @property {StrategyResult} stratD - BTL (Ltd)
 * @property {StrategyResult} stratE - BTL (Personal)
 * @property {StrategyResult} stratF - Home + BTL
 * @property {boolean} possibleB
 * @property {boolean} possibleD
 * @property {boolean} possibleE
 * @property {boolean} possibleF
 */

const Engine = {};

/**
 * @typedef {Object} SDLTBand
 * @property {number} limit
 * @property {number} rate
 */

/**
 * @typedef {Object} CorpTaxConfig
 * @property {number} smallProfitsLimit
 * @property {number} mainRateLimit
 * @property {number} smallRate
 * @property {number} mainRate
 * @property {number} marginalFraction
 */

/**
 * @typedef {Object} TaxConfig
 * @property {string} taxYear
 * @property {string} effectiveDate
 * @property {string} sdltJurisdiction
 * @property {number} isaAnnualLimit
 * @property {number} cgtAllowance
 * @property {number} rentARoomLimit
 * @property {number} section24ReliefRate
 * @property {CorpTaxConfig} corpTax
 * @property {{additionalSurcharge: number, ftbZeroLimit: number, ftbMaxPrice: number, ftbRate: number, bands: SDLTBand[]}} sdlt
 * @property {{basic: TaxRates, higher: TaxRates, additional: TaxRates}} bands
 */

/** @type {CorpTaxConfig} */
const UK_CORP_TAX = {
    smallProfitsLimit: 50000,
    mainRateLimit: 250000,
    smallRate: 0.19,
    mainRate: 0.25,
    marginalFraction: 3 / 200
};

/** @type {{additionalSurcharge: number, ftbZeroLimit: number, ftbMaxPrice: number, ftbRate: number, bands: SDLTBand[]}} */
const ENGLAND_NI_SDLT = {
    additionalSurcharge: 0.05,
    ftbZeroLimit: 300000,
    ftbMaxPrice: 500000,
    ftbRate: 0.05,
    bands: [
        { limit: 125000, rate: 0.00 },
        { limit: 250000, rate: 0.02 },
        { limit: 925000, rate: 0.05 },
        { limit: 1500000, rate: 0.10 },
        { limit: Infinity, rate: 0.12 }
    ]
};

/** @type {Record<string, TaxConfig>} */
Engine.TAX_REGIMES = {
    '2026/27': {
        taxYear: '2026/27',
        effectiveDate: 'April 2026',
        sdltJurisdiction: 'England & Northern Ireland',
        isaAnnualLimit: 20000,
        cgtAllowance: 3000,
        rentARoomLimit: 7500,
        section24ReliefRate: 0.20,
        corpTax: UK_CORP_TAX,
        sdlt: ENGLAND_NI_SDLT,
        bands: {
            basic: { income: 0.20, propertyIncome: 0.20, section24Relief: 0.20, cgt: 0.18, div: 0.1075, corp: 0.19 },
            higher: { income: 0.40, propertyIncome: 0.40, section24Relief: 0.20, cgt: 0.24, div: 0.3575, corp: 0.19 },
            additional: { income: 0.45, propertyIncome: 0.45, section24Relief: 0.20, cgt: 0.24, div: 0.3935, corp: 0.19 }
        }
    },
    '2027/28': {
        taxYear: '2027/28',
        effectiveDate: 'April 2027 — Budget 2026',
        sdltJurisdiction: 'England & Northern Ireland',
        isaAnnualLimit: 20000,
        cgtAllowance: 3000,
        rentARoomLimit: 7500,
        section24ReliefRate: 0.24,
        corpTax: UK_CORP_TAX,
        sdlt: ENGLAND_NI_SDLT,
        bands: {
            basic: { income: 0.20, propertyIncome: 0.24, section24Relief: 0.24, cgt: 0.18, div: 0.1075, corp: 0.19 },
            higher: { income: 0.40, propertyIncome: 0.44, section24Relief: 0.24, cgt: 0.24, div: 0.3575, corp: 0.19 },
            additional: { income: 0.45, propertyIncome: 0.49, section24Relief: 0.24, cgt: 0.24, div: 0.3935, corp: 0.19 }
        }
    }
};

/** @type {TaxConfig} */
Engine.TAX_CONFIG = Engine.TAX_REGIMES['2026/27'];

/**
 * @param {string} [taxYear='2026/27']
 * @returns {TaxConfig}
 */
Engine.getTaxConfig = function(taxYear = '2026/27') {
    return Engine.TAX_REGIMES[taxYear] || Engine.TAX_REGIMES['2026/27'];
};

/**
 * Resolve annual monthly budget growth (%) safely, falling back to rent inflation
 * when unset, cleared (`null`/`''`), or non-finite, and clamping at -99%.
 * @param {PersonalConfig} personal
 * @returns {number}
 */
Engine.getBudgetGrowthPct = function(personal) {
    const rawRentInf = personal && personal.rent ? Number(personal.rent.inflation) : 0;
    const fallback = Number.isFinite(rawRentInf) ? rawRentInf : 0;
    const raw = personal ? /** @type {unknown} */ (personal.budgetGrowth) : undefined;
    if (raw === undefined || raw === null || raw === '') return Math.max(-99, fallback);
    const parsed = Number(raw);
    return Math.max(-99, Number.isFinite(parsed) ? parsed : fallback);
};

/**
 * Base class for all financial strategies.
 * Defines the common interface and state management.
 * @abstract
 */
Engine.Strategy = class Strategy {
    /**
     * @param {string} name - Name of the strategy
     */
    constructor(name) {
        if (new.target === Engine.Strategy) {
            throw new Error("Cannot instantiate abstract class Strategy directly.");
        }
        /** @type {string} */
        this.name = name;
        /** @type {number[]} */
        this.netWorth = [];
        /** @type {number[]} */
        this.netWorthLiquid = [];
        /** @type {number[]} */
        this.liquidHistory = [];
        /** @type {number[]} */
        this.deadMoney = [];
        
        /** 
         * @type {{
         *   interest: number[],
         *   maintenance: number[],
         *   tax: number[],
         *   rent: number[],
         *   fees: number[]
         * }} 
         */
        this.breakdown = {
            interest: [],
            maintenance: [],
            tax: [],
            rent: [],
            fees: []
        };

        /** @type {number[]} */
        this.totalInterest = [];

        // Investment State (Common across strategies)
        /** @type {number} */
        this.isa = 0;
        /** @type {number} */
        this.gia = 0;
        /** @type {number} */
        this.giaBasis = 0;

        // Unfunded Cashflow Shortfall Tracking (personal + Ltd Co)
        /** @type {number} */
        this.unfundedShortfall = 0;
        /** @type {number} */
        this.peakShortfall = 0;
        /** @type {number[]} */
        this.shortfallHistory = [];
        /** @type {number[]} */
        this.peakShortfallHistory = [];
        /** @type {number | null} */
        this.firstShortfallYear = null;
        /** @type {number} */
        this.peakCoShortfall = 0;
        /** @type {number[]} */
        this.coShortfallHistory = [];
        /** @type {number[]} */
        this.peakCoShortfallHistory = [];
        /** @type {number | null} */
        this.firstCoShortfallYear = null;
    }

    /**
     * Simulate a single month.
     * @abstract
     * @param {number} monthIndex - 0-based month index
     * @param {SimulationInput} input - Global input configuration
     * @param {TaxRates} rates - Current tax rates
     */
    simulateMonth(monthIndex, input, rates) {
        throw new Error("Method 'simulateMonth()' must be implemented.");
    }

    /**
     * Calculate exit value at the end of a year.
     * @abstract
     * @param {number} year - 1-based year
     * @param {SimulationInput} input - Global input configuration
     * @param {TaxRates} rates - Current tax rates
     */
    calculateExit(year, input, rates) {
        throw new Error("Method 'calculateExit()' must be implemented.");
    }

    /**
     * Helper to record results for a year.
     * @param {number} gross - Gross Net Worth
     * @param {number} liquid - Liquid Net Worth
     * @param {number} liquidity - Liquid Assets available
     * @param {number} dead - Cumulative Dead Money
     * @param {Object} breakdown - Annual breakdown of costs
     * @param {number} [breakdown.interest]
     * @param {number} [breakdown.maintenance]
     * @param {number} [breakdown.rent]
     * @param {number} [breakdown.tax]
     * @param {number} [breakdown.fees]
     * @param {number} [coShortfall=0] - Active Ltd Co negative cash magnitude (-coCash when < 0)
     */
    recordYear(gross, liquid, liquidity, dead, breakdown, coShortfall = 0) {
        this.netWorth.push(gross - this.unfundedShortfall);
        this.netWorthLiquid.push(liquid - this.unfundedShortfall);
        this.liquidHistory.push(liquidity);
        this.deadMoney.push(dead);
        this.shortfallHistory.push(this.unfundedShortfall);
        this.peakShortfallHistory.push(this.peakShortfall);
        if (this.peakShortfall > 0 && this.firstShortfallYear === null) {
            this.firstShortfallYear = this.netWorth.length;
        }
        const activeCoShortfall = coShortfall < 0.01 ? 0 : coShortfall;
        if (activeCoShortfall > this.peakCoShortfall) this.peakCoShortfall = activeCoShortfall;
        this.coShortfallHistory.push(activeCoShortfall);
        this.peakCoShortfallHistory.push(this.peakCoShortfall);
        if (this.peakCoShortfall > 0 && this.firstCoShortfallYear === null) {
            this.firstCoShortfallYear = this.netWorth.length;
        }
        
        this.breakdown.interest.push(breakdown.interest || 0);
        this.breakdown.maintenance.push(breakdown.maintenance || 0);
        this.breakdown.rent.push(breakdown.rent || 0);
        this.breakdown.tax.push(breakdown.tax || 0);
        this.breakdown.fees.push(breakdown.fees || 0);
    }
    
    /**
     * Generic investment helper. Repays any active `unfundedShortfall` before investing
     * surplus into ISA/GIA so deficits cannot act as perpetual 0%-interest margin leverage.
     * @param {number} surplus - Monthly surplus (or deficit if negative)
     * @param {number} stockM - Stock market multiplier for the month
     * @param {string} [taxYear='2026/27'] - Tax regime key for ISA limit
     */
    invest(surplus, stockM, taxYear = '2026/27') {
        const isaAnnualLimit = Engine.getTaxConfig(taxYear).isaAnnualLimit;
        if (surplus > 0) {
            if (this.unfundedShortfall > 0) {
                const repay = Math.min(surplus, this.unfundedShortfall);
                this.unfundedShortfall -= repay;
                if (this.unfundedShortfall < 0.01) this.unfundedShortfall = 0;
                surplus -= repay;
            }
            if (surplus > 0) {
                let toISA = Math.min(surplus, isaAnnualLimit / 12);
                let toGIA = Math.max(0, surplus - toISA);
                this.isa = (this.isa + toISA) * stockM;
                this.gia = (this.gia + toGIA) * stockM;
                this.giaBasis = this.giaBasis + toGIA;
            } else {
                this.isa = this.isa * stockM;
                this.gia = this.gia * stockM;
            }
        } else {
            let n = -surplus;
            if (this.gia >= n) {
                const remainingRatio = this.gia > 0 ? (this.gia - n) / this.gia : 0;
                this.isa = this.isa * stockM;
                this.gia = (this.gia - n) * stockM;
                this.giaBasis = this.giaBasis * remainingRatio;
            } else {
                const neededFromIsa = n - this.gia;
                if (this.isa >= neededFromIsa) {
                    this.isa = (this.isa - neededFromIsa) * stockM;
                } else {
                    this.unfundedShortfall += (neededFromIsa - this.isa);
                    if (this.unfundedShortfall < 0.01) this.unfundedShortfall = 0;
                    this.isa = 0;
                }
                this.gia = 0;
                this.giaBasis = 0;
            }
        }
        if (this.unfundedShortfall > this.peakShortfall) {
            this.peakShortfall = this.unfundedShortfall;
        }
    }
};

/**
 * Strategy A: Rent & Invest
 */
Engine.RentStrategy = class RentStrategy extends Engine.Strategy {
    /**
     * @param {string} name
     * @param {PersonalConfig} personal
     */
    constructor(name, personal) {
        super(name);
        const initialIsa = Math.max(0, Math.min(personal.isaBalance, personal.liquidAssets));
        const initialGia = Math.max(0, personal.liquidAssets - initialIsa);
        /** @type {number} */
        this.isa = initialIsa;
        /** @type {number} */
        this.gia = initialGia;
        /** @type {number} */
        this.giaBasis = initialGia;
        /** @type {number} */
        this.cumulativeRent = 0;
        /** @type {number} */
        this.cumulativeDead = 0;
    }

    /**
     * @param {number} monthIndex
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    simulateMonth(monthIndex, input, rates) {
        const P = input.personal;
        const year = Math.floor(monthIndex / 12) + 1;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        const rentInf = P.rent.inflation / 100;
        const rentY = P.rent.current * Math.pow(1 + rentInf, year - 1);
        
        const budgetGrowth = Engine.getBudgetGrowthPct(P) / 100;
        const totalMonthlyBudget = (P.monthlySavings + P.rent.current) * Math.pow(Math.max(0, 1 + budgetGrowth), year - 1);
        
        const stockGrowth = P.stockGrowth / 100;
        const isStockCrash = input.settings.stockCrash || false;
        let stockM = Math.pow(Math.max(0, 1 + stockGrowth), 1 / 12);
        if (year === 1 && isStockCrash) stockM = Math.pow(0.7, 1/12);

        // Deduct rent
        this.cumulativeRent += rentY;
        this.cumulativeDead += rentY;
        
        const surplus = totalMonthlyBudget - rentY;
        this.invest(surplus, stockM, taxYear);
    }
    
    /**
     * @param {number} year
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    calculateExit(year, input, rates) {
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        const stockGross = this.isa + this.gia;
        const stockGain = Math.max(0, this.gia - this.giaBasis);
        
        // CGT Allowance from active tax regime
        let remAllowance = Engine.getTaxConfig(taxYear).cgtAllowance;
        const taxableStock = Math.max(0, stockGain - remAllowance);
        const stockLiquid = this.isa + (this.gia - taxableStock * rates.cgt);
        
        const liqHist = this.isa + this.gia; // Simple liq hist for rent

        this.recordYear(
            stockGross, 
            stockLiquid, 
            liqHist, 
            this.cumulativeDead, 
            { rent: this.cumulativeRent }
        );
    }
};

/**
 * Strategy B: Buy Home
 */
Engine.BuyStrategy = class BuyStrategy extends Engine.Strategy {
    /**
     * @param {string} name
     * @param {SimulationInput} input
     */
    constructor(name, input) {
        super(name);
        const P = input.personal;
        const H = input.home;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        // 1. Calculate Upfront Costs
        const isFTB = P.isFTB !== undefined ? P.isFTB : false;
        const deposit = H.price * (H.depositPct / 100);
        const acq = Engine.getAcquisitionCost(H.price, 'personal', isFTB, H.buyingCost, H.renoCost, taxYear);
        
        const totalUpfront = deposit + acq.total;
        
        // 2. Adjust Cash
        let isa = Math.max(0, Math.min(P.isaBalance, P.liquidAssets));
        let gia = Math.max(0, P.liquidAssets - isa);
        
        if (gia >= totalUpfront) {
            gia -= totalUpfront;
        } else {
            const rem = totalUpfront - gia;
            gia = 0;
            isa = Math.max(0, isa - rem);
        }
        
        /** @type {number} */
        this.isa = isa;
        /** @type {number} */
        this.gia = gia;
        /** @type {number} */
        this.giaBasis = gia; 
        
        // 3. Setup Mortgage
        /** @type {number} */
        this.debt = H.price - deposit;
        /** @type {number} */
        this.houseValue = H.renoCost > 0 ? (H.postWorkValue || H.price + H.renoCost) : H.price;
        /** @type {number} */
        this.propBasis = H.price + H.buyingCost + H.renoCost;
        
        /** @type {number} */
        this.monthlyPayment = Engine.calculateMortgage(this.debt, H.rate, H.term);
        
        // 4. Initial Dead Money
        /** @type {number} */
        this.cumulativeDead = acq.stamp + H.buyingCost;
        /** @type {number} */
        this.cumulativeInterest = 0;
        /** @type {number} */
        this.cumulativeMaint = 0;
        /** @type {number} */
        this.cumulativeFees = acq.stamp + H.buyingCost;
        /** @type {number} */
        this.cumulativeTax = 0;
    }

    /**
     * @param {number} monthIndex
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    simulateMonth(monthIndex, input, rates) {
        const P = input.personal;
        const H = input.home;
        const year = Math.floor(monthIndex / 12) + 1;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        const cfg = Engine.getTaxConfig(taxYear);
        
        // Inflation checks
        const rentInf = P.rent.inflation / 100;
        const stockGrowth = P.stockGrowth / 100;
        
        // 1. Mortgage Step
        const step = Engine.calculateMortgageStep(this.debt, H.rate, this.monthlyPayment, H.overpayment || 0);
        this.debt = step.newDebt;
        this.cumulativeInterest += step.interest;
        
        // 2. Maintenance
        let scH = H.serviceCharge * Math.pow(1 + rentInf, year - 1);
        let maint = (this.houseValue * (H.repairRate / 100) / 12) + (scH / 12);
        this.cumulativeMaint += maint;
        
        // 3. Dead Money
        this.cumulativeDead += (step.interest + maint);
        
        // 3b. Lodger Income
        let netL = 0;
        if (H.lodger && H.lodger.active && year <= H.lodger.years) {
            let l = H.lodger.income;
            let taxable = 0;
            if (l * 12 > cfg.rentARoomLimit) {
                taxable = (l - cfg.rentARoomLimit / 12);
            }
            let tax = Math.max(0, taxable * rates.propertyIncome);
            this.cumulativeTax += tax;
            netL = l - tax;
            this.cumulativeDead -= netL;
        }
        
        // 4. Invest Surplus
        const budgetGrowth = Engine.getBudgetGrowthPct(P) / 100;
        const totalMonthlyBudget = (P.monthlySavings + P.rent.current) * Math.pow(Math.max(0, 1 + budgetGrowth), year - 1);
        
        const isStockCrash = input.settings.stockCrash || false;
        let stockM = Math.pow(Math.max(0, 1 + stockGrowth), 1 / 12);
        if (year === 1 && isStockCrash) stockM = Math.pow(0.7, 1/12);
        
        const surplus = totalMonthlyBudget - (step.totalPaid + maint - netL);
        this.invest(surplus, stockM, taxYear);
    }
    
    /**
     * @param {number} year
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    calculateExit(year, input, rates) {
        const H = input.home;
        const P = input.personal;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        // Annual Appreciation
        const propGrowth = (P.propertyGrowth !== undefined ? P.propertyGrowth : 3.0) / 100;
        let propG = 1 + propGrowth;
        if (year === 1 && input.settings.propCrash) propG = propG * 0.85;
        
        this.houseValue *= propG;
        
        // Exit Val
        const res = Engine.getExitVal(
            this.isa, this.gia, this.giaBasis, 
            this.houseValue, this.debt, 
            'home', rates, 0, 
            H.sellingCostPct / 100, 
            this.propBasis,
            taxYear
        );
        
        const liqHist = this.isa + this.gia;
        
        this.recordYear(
            res.gross, 
            res.liquid, 
            liqHist, 
            this.cumulativeDead, 
            { 
                interest: this.cumulativeInterest, 
                maintenance: this.cumulativeMaint,
                fees: this.cumulativeFees,
                rent: 0, 
                tax: this.cumulativeTax 
            }
        );
    }
};

/**
 * Strategy D/E: Buy-to-Let
 */
Engine.BTLStrategy = class BTLStrategy extends Engine.Strategy {
    /**
     * @param {string} name
     * @param {SimulationInput} input
     * @param {string} wrapperType - 'company' or 'personal'
     */
    constructor(name, input, wrapperType) {
        super(name);
        /** @type {string} */
        this.wrapperType = wrapperType;
        const P = input.personal;
        const B = input.btl;
        
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        // 1. Calculate Upfront Costs
        const stampType = wrapperType === 'company' ? 'company' : 'additional';
        const deposit = B.price * (B.depositPct / 100);
        const buyingCost = B.buyingCost ?? 2000;
        const acq = Engine.getAcquisitionCost(B.price, stampType, false, buyingCost, 0, taxYear);
        
        const totalUpfront = deposit + acq.total;
        
        // 2. Adjust Cash
        let isa = Math.max(0, Math.min(P.isaBalance, P.liquidAssets));
        let gia = Math.max(0, P.liquidAssets - isa);
        
        if (gia >= totalUpfront) {
            gia -= totalUpfront;
        } else {
            const rem = totalUpfront - gia;
            gia = 0;
            isa = Math.max(0, isa - rem);
        }
        
        /** @type {number} */
        this.isa = isa;
        /** @type {number} */
        this.gia = gia;
        /** @type {number} */
        this.giaBasis = gia;
        
        // 3. Setup Mortgage
        /** @type {number} */
        this.debt = B.price - deposit;
        /** @type {number} */
        this.houseValue = B.price;
        /** @type {number} */
        this.propBasis = B.price + buyingCost + acq.stamp;
        
        const rate = (wrapperType === 'company') ? B.rateCompany : B.ratePersonal;
        
        if (B.mortgageType === 'interestOnly') {
            /** @type {number} */
            this.monthlyPayment = this.debt * (rate / 1200);
            /** @type {boolean} */
            this.isInterestOnly = true;
        } else {
            /** @type {number} */
            this.monthlyPayment = Engine.calculateMortgage(this.debt, rate, B.term);
            /** @type {boolean} */
            this.isInterestOnly = false;
        }
        /** @type {number} */
        this.rate = rate;
        
        // 4. State
        /** @type {number} */
        this.coCash = 0; // Cash inside company
        /** @type {number} */
        this.annualCoProfit = 0; // Annual trading/rental profit for combined exit-year Corp Tax band
        /** @type {number} */
        this.cumulativeDead = acq.stamp + buyingCost;
        /** @type {number} */
        this.cumulativeInterest = 0;
        /** @type {number} */
        this.cumulativeMaint = 0;
        /** @type {number} */
        this.cumulativeFees = acq.stamp + buyingCost;
        /** @type {number} */
        this.cumulativeRent = 0;
        /** @type {number} */
        this.cumulativeTax = 0;
    }

    /**
     * @param {number} monthIndex
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    simulateMonth(monthIndex, input, rates) {
        const P = input.personal;
        const B = input.btl;
        const year = Math.floor(monthIndex / 12) + 1;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        const rentInf = P.rent.inflation / 100;
        const stockGrowth = P.stockGrowth / 100;
        
        const step = Engine.calculateMortgageStep(this.debt, this.rate, this.monthlyPayment, B.overpayment || 0);
        this.debt = step.newDebt;
        this.cumulativeInterest += step.interest;
        
        let scB = B.serviceCharge * Math.pow(1 + rentInf, year - 1);
        let maint = (this.houseValue * (B.repairRate / 100) / 12) + (scB / 12);
        
        const rentY = P.rent.current * Math.pow(1 + rentInf, year - 1); 
        
        this.cumulativeMaint += maint;
        this.cumulativeRent += rentY; 
        
        let btlIncome = this.houseValue * (B.rentYield / 100) / 12;
        let profit = btlIncome - (step.interest + maint);
        let tax = 0;
        
        const scheduledPrincipal = step.principal - step.extra;

        if (this.wrapperType === 'company') {
            if (monthIndex % 12 === 0) this.annualCoProfit = 0;
            this.annualCoProfit += profit;
            tax = profit > 0 ? Engine.calculateCorpTax(profit * 12, taxYear) / 12 : 0;
            this.coCash += (profit - tax - scheduledPrincipal);
        } else {
            // HMRC ITTOIA 2005 s.274AA: finance cost tax credit capped at positive property profit
            const taxableProfit = Math.max(0, btlIncome - maint);
            const taxLiability = taxableProfit * rates.propertyIncome;
            const relievableInterest = Math.min(step.interest, taxableProfit);
            const relief = relievableInterest * rates.section24Relief;
            tax = Math.max(0, taxLiability - relief);
        }
        
        this.cumulativeTax += tax;
        this.cumulativeDead += (rentY + step.interest + maint + tax - btlIncome);
        
        const budgetGrowth = Engine.getBudgetGrowthPct(P) / 100;
        const totalMonthlyBudget = (P.monthlySavings + P.rent.current) * Math.pow(Math.max(0, 1 + budgetGrowth), year - 1);
        const isStockCrash = input.settings.stockCrash || false;
        let stockM = Math.pow(Math.max(0, 1 + stockGrowth), 1 / 12);
        if (year === 1 && isStockCrash) stockM = Math.pow(0.7, 1/12);
        
        let surplus = totalMonthlyBudget - rentY;
        
        if (this.wrapperType === 'company') {
            surplus -= step.extra; 
        } else {
            const cashFlow = btlIncome - step.totalPaid - maint - tax;
            surplus += cashFlow;
        }
        
        this.invest(surplus, stockM, taxYear);
    }
    
    /**
     * @param {number} year
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    calculateExit(year, input, rates) {
        const P = input.personal;
        const B = input.btl;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        const propGrowth = (P.propertyGrowth !== undefined ? P.propertyGrowth : 3.0) / 100;
        let propG = 1 + propGrowth;
        if (year === 1 && input.settings.propCrash) propG = propG * 0.85;
        
        this.houseValue *= propG;
        
        const type = this.wrapperType === 'company' ? 'company' : 'btl';
        
        const res = Engine.getExitVal(
            this.isa, this.gia, this.giaBasis, 
            this.houseValue, this.debt, 
            type, rates, this.coCash, 
            (B.sellingCostPct ?? 1.5) / 100, 
            this.propBasis,
            taxYear,
            this.annualCoProfit
        );
        
        const coCashAfterDiv = this.coCash > 0 ? this.coCash * (1 - rates.div) : this.coCash;
        const liqHist = this.isa + this.gia + coCashAfterDiv;
        const coShortfall = this.wrapperType === 'company' ? Math.max(0, -this.coCash) : 0;
        
        this.recordYear(
            res.gross, 
            res.liquid, 
            liqHist, 
            this.cumulativeDead, 
            { 
                interest: this.cumulativeInterest, 
                maintenance: this.cumulativeMaint,
                fees: this.cumulativeFees,
                rent: this.cumulativeRent, 
                tax: this.cumulativeTax 
            },
            coShortfall
        );
    }
};

/**
 * Strategy F: Home + BTL (Ltd Co)
 */
Engine.HybridStrategy = class HybridStrategy extends Engine.Strategy {
    /**
     * @param {string} name
     * @param {SimulationInput} input
     */
    constructor(name, input) {
        super(name);
        const P = input.personal;
        const H = input.home;
        const B = input.btl;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        // 1. Calculate Costs (Combined)
        const isFTB = P.isFTB !== undefined ? P.isFTB : false;
        const acqH = Engine.getAcquisitionCost(H.price, 'personal', isFTB, H.buyingCost, H.renoCost, taxYear);
        const depH = H.price * (H.depositPct / 100);
        
        const buyingCostBTL = B.buyingCost ?? 2000;
        const acqB = Engine.getAcquisitionCost(B.price, 'company', false, buyingCostBTL, 0, taxYear);
        const depB = B.price * (B.depositPct / 100);
        
        const totalUpfront = depH + acqH.total + depB + acqB.total;
        
        // 2. Adjust Cash
        let isa = Math.max(0, Math.min(P.isaBalance, P.liquidAssets));
        let gia = Math.max(0, P.liquidAssets - isa);
        
        if (gia >= totalUpfront) {
            gia -= totalUpfront;
        } else {
            const rem = totalUpfront - gia;
            gia = 0;
            isa = Math.max(0, isa - rem);
        }
        
        /** @type {number} */
        this.isa = isa;
        /** @type {number} */
        this.gia = gia;
        /** @type {number} */
        this.giaBasis = gia;
        
        // 3. Setup Mortgages
        // Home
        /** @type {number} */
        this.debtHome = H.price - depH;
        /** @type {number} */
        this.houseValueHome = H.renoCost > 0 ? (H.postWorkValue || H.price + H.renoCost) : H.price;
        /** @type {number} */
        this.propBasisBTL = B.price + buyingCostBTL + acqB.stamp;
        /** @type {number} */
        this.propBasisHome = H.price + H.buyingCost + H.renoCost;
        
        /** @type {number} */
        this.pmtHome = Engine.calculateMortgage(this.debtHome, H.rate, H.term);
        
        // BTL
        /** @type {number} */
        this.debtBTL = B.price - depB;
        /** @type {number} */
        this.houseValueBTL = B.price;
        if (B.mortgageType === 'interestOnly') {
            /** @type {number} */
            this.pmtBTL = this.debtBTL * (B.rateCompany / 1200);
        } else {
            /** @type {number} */
            this.pmtBTL = Engine.calculateMortgage(this.debtBTL, B.rateCompany, B.term);
        }
        
        // 4. State
        /** @type {number} */
        this.coCash = 0;
        /** @type {number} */
        this.annualCoProfit = 0;
        /** @type {number} */
        this.cumulativeDead = acqH.stamp + H.buyingCost + acqB.stamp + buyingCostBTL;
        /** @type {number} */
        this.cumulativeInterest = 0;
        /** @type {number} */
        this.cumulativeMaint = 0;
        /** @type {number} */
        this.cumulativeFees = this.cumulativeDead; 
        /** @type {number} */
        this.cumulativeRent = 0; 
        /** @type {number} */
        this.cumulativeTax = 0;
    }

    /**
     * @param {number} monthIndex
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    simulateMonth(monthIndex, input, rates) {
        const P = input.personal;
        const H = input.home;
        const B = input.btl;
        const year = Math.floor(monthIndex / 12) + 1;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        const cfg = Engine.getTaxConfig(taxYear);
        
        const rentInf = P.rent.inflation / 100;
        const stockGrowth = P.stockGrowth / 100;
        
        // 1. Home Loop
        const step1 = Engine.calculateMortgageStep(this.debtHome, H.rate, this.pmtHome, H.overpayment || 0);
        this.debtHome = step1.newDebt;
        let scH = H.serviceCharge * Math.pow(1 + rentInf, year - 1);
        let m1 = (this.houseValueHome * (H.repairRate / 100) / 12) + (scH / 12);
        
        // 2. BTL Loop
        const step2 = Engine.calculateMortgageStep(this.debtBTL, B.rateCompany, this.pmtBTL, B.overpayment || 0); 
        this.debtBTL = step2.newDebt;
        let scB = B.serviceCharge * Math.pow(1 + rentInf, year - 1);
        let m2 = (this.houseValueBTL * (B.repairRate / 100) / 12) + (scB / 12);
        
        this.cumulativeInterest += (step1.interest + step2.interest);
        this.cumulativeMaint += (m1 + m2);
        
        let btlIncome = this.houseValueBTL * (B.rentYield / 100) / 12;
        let profit = btlIncome - (step2.interest + m2);
        if (monthIndex % 12 === 0) this.annualCoProfit = 0;
        this.annualCoProfit += profit;
        let tax = profit > 0 ? Engine.calculateCorpTax(profit * 12, taxYear) / 12 : 0;
        const scheduledPrincipalBTL = step2.principal - step2.extra;
        
        this.cumulativeTax += tax;
        this.coCash += (profit - tax - scheduledPrincipalBTL);
        
        this.cumulativeDead += (step1.interest + m1 + step2.interest + m2 + tax - btlIncome);
        
        let netL = 0;
        if (H.lodger && H.lodger.active && year <= H.lodger.years) {
             let l = H.lodger.income;
             let taxable = Math.max(0, l * 12 > cfg.rentARoomLimit ? (l - cfg.rentARoomLimit / 12) : 0);
             let t = taxable * rates.propertyIncome;
             netL = l - t;
             this.cumulativeDead -= netL;
        }

        const budgetGrowth = Engine.getBudgetGrowthPct(P) / 100;
        const totalMonthlyBudget = (P.monthlySavings + P.rent.current) * Math.pow(Math.max(0, 1 + budgetGrowth), year - 1);
        const isStockCrash = input.settings.stockCrash || false;
        let stockM = Math.pow(Math.max(0, 1 + stockGrowth), 1 / 12);
        if (year === 1 && isStockCrash) stockM = Math.pow(0.7, 1/12);
        
        const surplus = totalMonthlyBudget - (step1.totalPaid + m1) - step2.extra + netL;
        
        this.invest(surplus, stockM, taxYear);
    }
    
    /**
     * @param {number} year
     * @param {SimulationInput} input
     * @param {TaxRates} rates
     */
    calculateExit(year, input, rates) {
        const H = input.home;
        const B = input.btl;
        const P = input.personal;
        const taxYear = (input.settings && input.settings.taxYear) || '2026/27';
        
        const propGrowth = (P.propertyGrowth !== undefined ? P.propertyGrowth : 3.0) / 100;
        let propG = 1 + propGrowth;
        if (year === 1 && input.settings.propCrash) propG = propG * 0.85;
        
        this.houseValueHome *= propG;
        this.houseValueBTL *= propG;
        
        const stockGross = this.isa + this.gia;
        const stockGain = Math.max(0, this.gia - this.giaBasis);
        let remAllowance = Engine.getTaxConfig(taxYear).cgtAllowance;
        const taxableStock = Math.max(0, stockGain - remAllowance);
        remAllowance = Math.max(0, remAllowance - stockGain);
        const stockLiquid = this.isa + (this.gia - taxableStock * rates.cgt);
        
        const hSellFee = this.houseValueHome * (H.sellingCostPct / 100);
        const hGross = Math.max(0, this.houseValueHome - this.debtHome);
        const hLiquid = Math.max(0, this.houseValueHome - hSellFee - this.debtHome);
        
        const bSellFee = this.houseValueBTL * ((B.sellingCostPct ?? 1.5) / 100);
        const bGross = Math.max(0, this.houseValueBTL - this.debtBTL) + this.coCash;
        let bProceeds = Math.max(0, this.houseValueBTL - bSellFee - this.debtBTL);
        const bGain = (this.houseValueBTL - bSellFee) - this.propBasisBTL;
        if (bGain > 0) {
            const baseProfit = Math.max(0, this.annualCoProfit);
            bProceeds -= (Engine.calculateCorpTax(baseProfit + bGain, taxYear) - Engine.calculateCorpTax(baseProfit, taxYear));
        }
        const totalCoCash = bProceeds + this.coCash;
        const bLiquid = totalCoCash > 0 ? totalCoCash * (1 - rates.div) : totalCoCash;
        
        const coCashAfterDiv = this.coCash > 0 ? this.coCash * (1 - rates.div) : this.coCash;
        const liqHist = this.isa + this.gia + coCashAfterDiv; 
        const coShortfall = Math.max(0, -this.coCash);
        
        this.recordYear(
            stockGross + hGross + bGross,
            stockLiquid + hLiquid + bLiquid,
            liqHist,
            this.cumulativeDead,
            {
                interest: this.cumulativeInterest,
                maintenance: this.cumulativeMaint,
                fees: this.cumulativeFees,
                rent: 0,
                tax: this.cumulativeTax
            },
            coShortfall
        );
    }
};

/**
 * @param {string} band - 'basic', 'higher', or 'additional'
 * @param {string} [taxYear='2026/27']
 * @returns {TaxRates}
 */
Engine.getTaxRates = function(band, taxYear = '2026/27') {
    const { bands } = Engine.getTaxConfig(taxYear);
    if (band === 'basic') return { ...bands.basic };
    if (band === 'higher') return { ...bands.higher };
    return { ...bands.additional };
};

/**
 * UK Corporation Tax with HMRC marginal relief (19% <= £50k, 25% >= £250k, 26.5% marginal band).
 * @param {number} annualProfit
 * @param {string} [taxYear='2026/27']
 * @returns {number}
 */
Engine.calculateCorpTax = function(annualProfit, taxYear = '2026/27') {
    if (annualProfit <= 0) return 0;
    const ct = Engine.getTaxConfig(taxYear).corpTax;
    if (annualProfit <= ct.smallProfitsLimit) return annualProfit * ct.smallRate;
    if (annualProfit >= ct.mainRateLimit) return annualProfit * ct.mainRate;
    return (annualProfit * ct.mainRate) - ((ct.mainRateLimit - annualProfit) * ct.marginalFraction);
};

/**
 * @param {number} price - Property Price
 * @param {string} type - 'personal', 'company', or 'additional'
 * @param {boolean} isFTB - First Time Buyer
 * @param {string} [taxYear='2026/27'] - Tax regime key
 * @returns {number} Stamp Duty Tax
 */
Engine.calculateStampDuty = function(price, type, isFTB, taxYear = '2026/27') {
    const sdlt = Engine.getTaxConfig(taxYear).sdlt;
    if (type === 'personal' && isFTB && price <= sdlt.ftbMaxPrice) {
        return (price <= sdlt.ftbZeroLimit) ? 0 : (price - sdlt.ftbZeroLimit) * sdlt.ftbRate;
    }
    let tax = 0, rem = price, prev = 0;
    for (const b of sdlt.bands) {
        let r = b.rate;
        if (type === 'company' || type === 'additional') r += sdlt.additionalSurcharge;
        let taxable = Math.min(rem, b.limit - prev);
        if (taxable > 0) { tax += taxable * r; rem -= taxable; }
        prev = b.limit; if (rem <= 0) break;
    }
    return tax;
};

/**
 * @param {number} principal - Loan amount
 * @param {number} rate - Annual interest rate (%)
 * @param {number} years - Loan term
 * @returns {number} Monthly payment
 */
Engine.calculateMortgage = function(principal, rate, years) {
    const r = rate / 1200; const n = years * 12;
    if (r === 0) return principal / n;
    return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
};

/**
 * @param {number} price
 * @param {string} stampType
 * @param {boolean} isFTB
 * @param {number} buyingCost
 * @param {number} reno
 * @param {string} [taxYear='2026/27']
 * @returns {{stamp: number, total: number}}
 */
Engine.getAcquisitionCost = function(price, stampType, isFTB, buyingCost, reno, taxYear = '2026/27') {
    const stamp = Engine.calculateStampDuty(price, stampType, isFTB, taxYear);
    return { stamp, total: stamp + buyingCost + reno };
};

/**
 * @param {number} debt - Current debt
 * @param {number} rate - Annual interest rate (%)
 * @param {number} scheduledPayment - Standard monthly payment
 * @param {number} [overpayment] - Optional extra payment
 * @returns {{interest: number, principal: number, totalPaid: number, newDebt: number, extra: number}}
 */
Engine.calculateMortgageStep = function(debt, rate, scheduledPayment, overpayment = 0) {
    if (debt <= 0) return { interest: 0, principal: 0, totalPaid: 0, newDebt: 0, extra: 0 };
    
    const monthlyRate = rate / 1200;
    let interest = debt * monthlyRate;
    
    // Handle final payment (if scheduled payment > remaining balance + interest)
    // scheduledPayment is fixed.
    // If (debt + interest) < scheduledPayment, we just pay off everything.
    let actualPayment = scheduledPayment;
    if ((debt + interest) < scheduledPayment) actualPayment = debt + interest;
    
    let principal = actualPayment - interest;
    let extra = 0;
    
    if (overpayment > 0) {
        // Can we afford overpayment? Assumed yes (check caller).
        // Cap at remaining debt
        extra = Math.min(overpayment, debt - principal);
    }
    
    let totalPaid = actualPayment + extra;
    let newDebt = debt - (principal + extra);
    if (newDebt < 0.01) newDebt = 0; // Floating point hygiene
    
    return { interest, principal: principal + extra, totalPaid, newDebt, extra };
};

/**
 * @param {number} isa
 * @param {number} gia
 * @param {number} giaBasis
 * @param {number} houseV
 * @param {number} debt
 * @param {string} type - 'home', 'btl', 'company', or 'none'
 * @param {TaxRates} rates
 * @param {number} [cashCo] - Cash inside Ltd Co
 * @param {number} [sellCostPct] - Selling cost percentage (decimal)
 * @param {number} [propBasis] - Base cost for CGT
 * @param {string} [taxYear='2026/27'] - Tax regime key
 * @param {number} [annualCoProfit=0] - Exit-year rental profit for combined Corp Tax marginal band
 * @returns {{gross: number, liquid: number}}
 */
Engine.getExitVal = function(isa, gia, giaBasis, houseV, debt, type, rates, cashCo=0, sellCostPct=0.015, propBasis=0, taxYear='2026/27', annualCoProfit=0) {
    const stockGross = isa + gia;
    const propGross = Math.max(0, houseV - debt);
    const coGross = cashCo;
    const gross = stockGross + propGross + coGross;

    const stockGain = Math.max(0, gia - giaBasis);
    // CGT Annual Exempt Amount (Applied to Stock first, then Property)
    let remAllowance = Engine.getTaxConfig(taxYear).cgtAllowance;
    
    const taxableStock = Math.max(0, stockGain - remAllowance);
    remAllowance = Math.max(0, remAllowance - stockGain);
    
    const stockLiquid = isa + (gia - taxableStock * rates.cgt);

    let propLiquid = 0;
    let coLiquid = 0;

    if (type === 'company') {
        const sellFee = houseV * sellCostPct;
        let proceeds = Math.max(0, houseV - sellFee - debt);
        const gain = (houseV - sellFee) - propBasis; 
        if (gain > 0) {
            const baseProfit = Math.max(0, annualCoProfit);
            const corpTax = Engine.calculateCorpTax(baseProfit + gain, taxYear) - Engine.calculateCorpTax(baseProfit, taxYear);
            proceeds -= corpTax;
        }
        const totalCoCash = proceeds + cashCo;
        coLiquid = totalCoCash > 0 ? totalCoCash * (1 - rates.div) : totalCoCash;
    } else if (type !== 'none') {
        if (houseV > 0) {
            const sellFee = houseV * sellCostPct;
            let proceeds = Math.max(0, houseV - sellFee - debt);
            if (type === 'btl') {
                const gain = (houseV - sellFee) - propBasis;
                if (gain > 0) {
                    const taxableProp = Math.max(0, gain - remAllowance);
                    proceeds -= (taxableProp * rates.cgt);
                }
            }
            propLiquid = proceeds;
        }
    }

    const liquid = stockLiquid + propLiquid + coLiquid;
    return { gross, liquid };
};

/**
 * @param {SimulationInput} V
 * @returns {SimulationResult}
 */
Engine.simulateStrategies = function(V) {
    const P = V.personal;
    const H = V.home;
    const B = V.btl;
    const taxYear = (V.settings && V.settings.taxYear) || '2026/27';
    const rates = Engine.getTaxRates(P.taxBand, taxYear);
    const years = 40;

    /** @type {(name: string) => any} */
    const getDummy = (name) => ({
        name,
        netWorth: Array(years).fill(0),
        netWorthLiquid: Array(years).fill(0),
        liquidHistory: Array(years).fill(0),
        deadMoney: Array(years).fill(0),
        shortfallHistory: Array(years).fill(0),
        peakShortfallHistory: Array(years).fill(0),
        firstShortfallYear: null,
        coShortfallHistory: Array(years).fill(0),
        peakCoShortfallHistory: Array(years).fill(0),
        firstCoShortfallYear: null,
        breakdown: { interest: [], maintenance: [], tax: [], rent: [], fees: [] },
        totalInterest: []
    });

    // Strategy A: Rent
    const sA = new Engine.RentStrategy("Rent", V.personal);

    // Strategy B: Buy Home
    /** @type {Engine.BuyStrategy | null} */
    let sB = null;
    let possibleB = false;
    let inputB = V; // Default
    if (H.active) {
        const isFTB = P.isFTB !== undefined ? P.isFTB : false;
        const deposit = H.price * (H.depositPct / 100);
        const acq = Engine.getAcquisitionCost(H.price, 'personal', isFTB, H.buyingCost, H.renoCost, taxYear);
        if (P.liquidAssets >= deposit + acq.total) {
            possibleB = true;
            // Clone input to disable lodger for pure Buy Strategy
            inputB = JSON.parse(JSON.stringify(V));
            inputB.home.lodger.active = false;
            sB = new Engine.BuyStrategy("Buy Home", inputB);
        }
    }
    if (!sB) sB = /** @type {Engine.BuyStrategy} */ (getDummy("Buy Home"));

    // Strategy C: Buy + Lodger
    /** @type {Engine.BuyStrategy | null} */
    let sC = null;
    let possibleC = false;
    if (possibleB && H.lodger.active) {
        sC = new Engine.BuyStrategy("Buy Home + Lodger", V);
        possibleC = true;
    }
    if (!sC) sC = /** @type {Engine.BuyStrategy} */ (getDummy("Buy Home + Lodger"));

    // Strategy D: BTL (Co)
    /** @type {Engine.BTLStrategy | null} */
    let sD = null;
    let possibleD = false;
    if (B.active && B.wrappers.company) {
        const deposit = B.price * (B.depositPct / 100);
        const acq = Engine.getAcquisitionCost(B.price, 'company', false, B.buyingCost ?? 2000, 0, taxYear);
        if (P.liquidAssets >= deposit + acq.total) {
            sD = new Engine.BTLStrategy("BTL (Ltd Co)", V, 'company');
            possibleD = true;
        }
    }
    if (!sD) sD = /** @type {Engine.BTLStrategy} */ (getDummy("BTL (Ltd Co)"));

    // Strategy E: BTL (Personal)
    /** @type {Engine.BTLStrategy | null} */
    let sE = null;
    let possibleE = false;
    if (B.active && B.wrappers.personal) {
        const deposit = B.price * (B.depositPct / 100);
        const acq = Engine.getAcquisitionCost(B.price, 'additional', false, B.buyingCost ?? 2000, 0, taxYear);
        if (P.liquidAssets >= deposit + acq.total) {
            sE = new Engine.BTLStrategy("BTL (Personal)", V, 'personal');
            possibleE = true;
        }
    }
    if (!sE) sE = /** @type {Engine.BTLStrategy} */ (getDummy("BTL (Personal)"));

    // Strategy F: Home + BTL
    /** @type {Engine.HybridStrategy | null} */
    let sF = null;
    let possibleF = false;
    let inputF = V;
    if (H.active && B.active && B.wrappers.company) {
        const isFTB = P.isFTB !== undefined ? P.isFTB : false;
        const acqH = Engine.getAcquisitionCost(H.price, 'personal', isFTB, H.buyingCost, H.renoCost, taxYear);
        const depH = H.price * (H.depositPct / 100);
        
        const acqB = Engine.getAcquisitionCost(B.price, 'company', false, B.buyingCost ?? 2000, 0, taxYear);
        const depB = B.price * (B.depositPct / 100);
        
        if (P.liquidAssets >= depH + acqH.total + depB + acqB.total) {
            possibleF = true;
            inputF = JSON.parse(JSON.stringify(V));
            inputF.home.lodger.active = false; // Disable lodger for F (as per original logic)
            sF = new Engine.HybridStrategy("Home + BTL", inputF);
        }
    }
    if (!sF) sF = /** @type {Engine.HybridStrategy} */ (getDummy("Home + BTL"));

    // Simulation Loop
    for (let y = 1; y <= years; y++) {
        for (let m = 0; m < 12; m++) {
            const mi = (y - 1) * 12 + m;
            sA.simulateMonth(mi, V, rates);
            if (possibleB) sB.simulateMonth(mi, inputB, rates);
            if (possibleC) sC.simulateMonth(mi, V, rates);
            if (possibleD) sD.simulateMonth(mi, V, rates);
            if (possibleE) sE.simulateMonth(mi, V, rates);
            if (possibleF) sF.simulateMonth(mi, inputF, rates);
        }
        
        sA.calculateExit(y, V, rates);
        if (possibleB) sB.calculateExit(y, inputB, rates);
        if (possibleC) sC.calculateExit(y, V, rates);
        if (possibleD) sD.calculateExit(y, V, rates);
        if (possibleE) sE.calculateExit(y, V, rates);
        if (possibleF) sF.calculateExit(y, inputF, rates);
    }

    // Compat aliases
    [sA, sB, sC, sD, sE, sF].forEach(s => {
        if (s) s.totalInterest = s.breakdown.interest;
    });

    return { stratA:sA, stratB:sB, stratC:sC, stratD:sD, stratE:sE, stratF:sF, possibleB, possibleD, possibleE, possibleF };
};

/**
 * @param {SimulationResult} nominalResults
 * @param {number} ratePct - Inflation rate (%)
 * @returns {SimulationResult}
 */
Engine.adjustForInflation = function(nominalResults, ratePct) {
    const rate = ratePct / 100;
    /**
     * @param {number} val
     * @param {number} year
     * @returns {number}
     */
    const adjust = (val, year) => val / Math.pow(1 + rate, year);

    /**
     * Deflate a cumulative nominal flow series by discounting each annual delta by its year factor,
     * keeping any Day-0 outlay (such as upfront stamp duty/fees) un-discounted.
     * @param {number[]} arr
     * @param {number} [initialAtZero]
     * @returns {number[]}
     */
    const deflateCumulative = (arr, initialAtZero = 0) => {
        let running = initialAtZero;
        return arr.map((/** @type {number} */ v, /** @type {number} */ i) => {
            const prev = i === 0 ? initialAtZero : arr[i - 1];
            const delta = v - prev;
            running += adjust(delta, i + 1);
            return running;
        });
    };

    // Deep clone results to avoid mutation
    const realResults = JSON.parse(JSON.stringify(nominalResults));

    // Iterate over all strategies (A-F)
    ['stratA', 'stratB', 'stratC', 'stratD', 'stratE', 'stratF'].forEach(s => {
        const strat = realResults[s];
        if (!strat) return;

        if (Array.isArray(strat.netWorth)) {
            strat.netWorth = strat.netWorth.map((/** @type {number} */ v, /** @type {number} */ i) => adjust(v, i + 1));
        }
        if (Array.isArray(strat.netWorthLiquid)) {
            strat.netWorthLiquid = strat.netWorthLiquid.map((/** @type {number} */ v, /** @type {number} */ i) => adjust(v, i + 1));
        }
        if (Array.isArray(strat.liquidHistory)) {
            strat.liquidHistory = strat.liquidHistory.map((/** @type {number} */ v, /** @type {number} */ i) => adjust(v, i + 1));
        }

        const day0Fees = (strat.breakdown && Array.isArray(strat.breakdown.fees) && strat.breakdown.fees.length > 0)
            ? strat.breakdown.fees[0]
            : 0;

        if (Array.isArray(strat.deadMoney)) {
            strat.deadMoney = deflateCumulative(strat.deadMoney, day0Fees);
        }
        const deflateRunningPeak = (/** @type {number[]} */ peakArr, /** @type {number[] | undefined} */ realActiveArr) => {
            let realPeak = 0;
            return peakArr.map((/** @type {number} */ v, /** @type {number} */ i) => {
                const prevNom = i === 0 ? 0 : peakArr[i - 1];
                if (v > prevNom) realPeak = Math.max(realPeak, adjust(v, i + 1));
                if (realActiveArr && realActiveArr[i] > realPeak) realPeak = realActiveArr[i];
                return realPeak;
            });
        };

        if (Array.isArray(strat.shortfallHistory)) {
            strat.shortfallHistory = strat.shortfallHistory.map((/** @type {number} */ v, /** @type {number} */ i) => adjust(v, i + 1));
        }
        if (Array.isArray(strat.peakShortfallHistory)) {
            strat.peakShortfallHistory = deflateRunningPeak(strat.peakShortfallHistory, strat.shortfallHistory);
        }
        if (Array.isArray(strat.coShortfallHistory)) {
            strat.coShortfallHistory = strat.coShortfallHistory.map((/** @type {number} */ v, /** @type {number} */ i) => adjust(v, i + 1));
        }
        if (Array.isArray(strat.peakCoShortfallHistory)) {
            strat.peakCoShortfallHistory = deflateRunningPeak(strat.peakCoShortfallHistory, strat.coShortfallHistory);
        }

        if (strat.breakdown) {
            if (Array.isArray(strat.breakdown.fees)) {
                strat.breakdown.fees = deflateCumulative(strat.breakdown.fees, day0Fees);
            }
            if (Array.isArray(strat.breakdown.interest)) {
                strat.breakdown.interest = deflateCumulative(strat.breakdown.interest, 0);
            }
            if (Array.isArray(strat.breakdown.maintenance)) {
                strat.breakdown.maintenance = deflateCumulative(strat.breakdown.maintenance, 0);
            }
            if (Array.isArray(strat.breakdown.tax)) {
                strat.breakdown.tax = deflateCumulative(strat.breakdown.tax, 0);
            }
            if (Array.isArray(strat.breakdown.rent)) {
                strat.breakdown.rent = deflateCumulative(strat.breakdown.rent, 0);
            }
            if (Array.isArray(strat.breakdown.interest)) {
                strat.totalInterest = strat.breakdown.interest;
            }
        } else if (Array.isArray(strat.totalInterest)) {
            strat.totalInterest = deflateCumulative(strat.totalInterest, 0);
        }
    });
    return realResults;
};

/**
 * @param {SimulationInput} V
 * @param {number} [targetYear]
 * @returns {{xLabels: string[], yLabels: string[], rows: {val: number, winner: string, isCenter: boolean}[][]} | null}
 */
Engine.calculateSensitivityMatrix = function(V, targetYear = 10) {
    if (!V.home || !V.home.active) return null;

    const years = targetYear; // Evaluation horizon
    const baseGrowth = V.personal.propertyGrowth !== undefined ? V.personal.propertyGrowth : 3.0;
    const baseRate = V.home.rate !== undefined ? V.home.rate : 4.5;
    
    // Generate ranges (+/- 2% in 1% steps), shifting by integer steps so baseRate stays in the grid
    const growthRange = [baseGrowth - 2, baseGrowth - 1, baseGrowth, baseGrowth + 1, baseGrowth + 2];
    const shift = Math.ceil(Math.max(0, 2 - baseRate));
    const minRate = baseRate - 2 + shift;
    const rateRange = [minRate + 4, minRate + 3, minRate + 2, minRate + 1, minRate];
    
    const isGross = !!(V.settings && V.settings.valuationMode === 'gross');
    const isInflationAdjusted = !!(V.settings && V.settings.inflationAdjusted);

    const matrix = [];
    for (const r of rateRange) {
        const row = [];
        for (const g of growthRange) {
            // Deep clone state
            const clone = JSON.parse(JSON.stringify(V));
            clone.personal.propertyGrowth = g;
            clone.home.rate = r;
            
            let results = Engine.simulateStrategies(clone);
            if (isInflationAdjusted) {
                results = Engine.adjustForInflation(results, clone.personal.rent.inflation);
            }
            const rentArr = isGross ? results.stratA.netWorth : results.stratA.netWorthLiquid;
            const buyArr = isGross ? results.stratB.netWorth : results.stratB.netWorthLiquid;
            const rentNW = rentArr[years - 1];
            const buyNW = buyArr[years - 1];
            
            const diff = buyNW - rentNW;
            row.push({
                val: diff,
                winner: diff > 0 ? 'Buy' : 'Rent',
                isCenter: (Math.abs(g - baseGrowth) < 1e-9 && Math.abs(r - baseRate) < 1e-9)
            });
        }
        matrix.push(row);
    }
    
    return {
        xLabels: growthRange.map(v => v.toFixed(1) + '%'),
        yLabels: rateRange.map(v => v.toFixed(1) + '%'),
        rows: matrix
    };
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
} else {
    // @ts-ignore
    window.Engine = Engine;
}