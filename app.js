const encodeBase64Utf8 = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let idx = 0; idx < bytes.length; idx++) {
        bin += String.fromCharCode(bytes[idx]);
    }
    return btoa(bin);
};

const decodeBase64Utf8 = (b64) => {
    const bin = atob(b64);
    try {
        const bytes = new Uint8Array(bin.length);
        for (let idx = 0; idx < bin.length; idx++) {
            bytes[idx] = bin.charCodeAt(idx);
        }
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return bin;
    }
};

// Core Logic (Testable)
function calculatorLogic() {
    // --- Closure State (Non-Reactive) ---
    // Storing charts here prevents Alpine from Proxying them, 
    // avoiding "Maximum call stack size exceeded" errors.
    // Non-reactive cache for computed snapshot simulation
    let nwChart = null;
    let dmChart = null;
    let snapshotCache = null;
    let snapshotCacheInfl = null;
    let snapshotCacheInflRate = null;
    let wizardOpenerEl = null;

    const SNAPSHOT_STORAGE_KEY = 'rentVsBuySnapshot_v1';
    const SCOUT_DISMISSED_KEY = 'rentVsBuyScoutDismissed_v1';

    const STRATEGY_COLORS = {
        A: '#94a3b8', // Rent
        B: '#3b82f6', // Buy Home
        C: '#10b981', // Buy Home + Lodger
        D: '#8b5cf6', // BTL (Ltd Co)
        E: '#f97316', // BTL (Personal)
        F: '#eab308'  // Home + BTL
    };

    const STRATEGY_BAR_CLASSES = {
        A: 'bg-slate-700',
        B: 'bg-blue-600',
        C: 'bg-emerald-600',
        D: 'bg-violet-600',
        E: 'bg-orange-600',
        F: 'bg-amber-600'
    };

    const STRATEGY_NAMES = {
        A: 'Rent',
        B: 'Buy Home',
        C: 'Buy Home + Lodger',
        D: 'BTL (Ltd Co)',
        E: 'BTL (Personal)',
        F: 'Home + BTL'
    };

    const safeStorageGet = (key) => {
        try {
            return (typeof localStorage !== 'undefined' && localStorage.getItem) ? localStorage.getItem(key) : null;
        } catch {
            return null;
        }
    };

    const safeStorageSet = (key, val) => {
        try {
            if (typeof localStorage !== 'undefined' && localStorage.setItem) localStorage.setItem(key, val);
        } catch {
            // Ignore storage quota or privacy-mode errors
        }
    };

    const safeStorageRemove = (key) => {
        try {
            if (typeof localStorage !== 'undefined' && localStorage.removeItem) localStorage.removeItem(key);
        } catch {
            // Ignore storage errors
        }
    };

    const getDefaults = () => ({
        personal: {
            liquidAssets: 45000, isaBalance: 20000, monthlySavings: 1000,
            stockGrowth: 7.0, propertyGrowth: 3.0, budgetGrowth: 3.0, taxBand: 'higher',
            rent: { current: 1250, inflation: 3 },
            isFTB: true
        },
        home: {
            active: true, price: 300000, depositPct: 10, term: 30, rate: 4.5,
            repairRate: 1.0, serviceCharge: 0, buyingCost: 3000, sellingCostPct: 1.5,
            renoCost: 0, postWorkValue: 300000, overpayment: 0,
            lodger: { active: false, income: 625, years: 2 },
            buyingCostDirty: false,
            postWorkValueDirty: false
        },
        btl: {
            active: false, price: 200000, depositPct: 25, term: 30,
            ratePersonal: 4.5, rateCompany: 5.5,
            repairRate: 0.5, serviceCharge: 1500, rentYield: 5.0,
            wrappers: { personal: true, company: true },
            buyingCost: 3000, sellingCostPct: 1.5, overpayment: 0,
            mortgageType: 'interestOnly'
        },
        settings: { taxYear: '2026/27', valuationMode: 'liquid', stockCrash: false, propCrash: false, inflationAdjusted: false }
    });

    const ALLOWED_TAX_BANDS = ['basic', 'higher', 'additional'];
    const ALLOWED_TAX_YEARS = ['2026/27', '2027/28'];
    const ALLOWED_MORTGAGE_TYPES = ['interestOnly', 'repayment'];
    const ALLOWED_VALUATION_MODES = ['liquid', 'gross'];
    const ALLOWED_STRATEGY_CODES = ['A', 'B', 'C', 'D', 'E', 'F'];

    const escapeHtml = (val) => String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const toFiniteNum = (val, fallback, min = -Infinity, max = Infinity) => {
        const safeFallback = Math.min(max, Math.max(min, fallback));
        if (val === undefined || val === null || val === '') return safeFallback;
        const n = Number(val);
        if (!Number.isFinite(n)) return safeFallback;
        return Math.min(max, Math.max(min, n));
    };

    const toBool = (val, fallback) => (typeof val === 'boolean' ? val : fallback);
    const toEnum = (val, allowed, fallback) => (allowed.includes(val) ? val : fallback);

    const mergeWithDefaults = (raw) => {
        const base = getDefaults();
        if (!raw || typeof raw !== 'object') return base;
        const p = (raw.personal && typeof raw.personal === 'object') ? raw.personal : {};
        const pr = (p.rent && typeof p.rent === 'object') ? p.rent : {};
        const h = (raw.home && typeof raw.home === 'object') ? raw.home : {};
        const hl = (h.lodger && typeof h.lodger === 'object') ? h.lodger : {};
        const b = (raw.btl && typeof raw.btl === 'object') ? raw.btl : {};
        const bw = (b.wrappers && typeof b.wrappers === 'object') ? b.wrappers : {};
        const s = (raw.settings && typeof raw.settings === 'object') ? raw.settings : {};

        return {
            personal: {
                liquidAssets: toFiniteNum(p.liquidAssets, base.personal.liquidAssets, 0),
                isaBalance: toFiniteNum(p.isaBalance, base.personal.isaBalance, 0),
                monthlySavings: toFiniteNum(p.monthlySavings, base.personal.monthlySavings, 0),
                stockGrowth: toFiniteNum(p.stockGrowth, base.personal.stockGrowth, -99, 100),
                propertyGrowth: toFiniteNum(p.propertyGrowth, base.personal.propertyGrowth, -99, 100),
                budgetGrowth: toFiniteNum(p.budgetGrowth, base.personal.budgetGrowth, -99, 100),
                taxBand: toEnum(p.taxBand, ALLOWED_TAX_BANDS, base.personal.taxBand),
                rent: {
                    current: toFiniteNum(pr.current, base.personal.rent.current, 0),
                    inflation: toFiniteNum(pr.inflation, base.personal.rent.inflation, -99, 100)
                },
                isFTB: toBool(p.isFTB, base.personal.isFTB)
            },
            home: {
                active: toBool(h.active, base.home.active),
                price: toFiniteNum(h.price, base.home.price, 0),
                depositPct: toFiniteNum(h.depositPct, base.home.depositPct, 0, 100),
                term: toFiniteNum(h.term, base.home.term, 1, 100),
                rate: toFiniteNum(h.rate, base.home.rate, 0, 100),
                repairRate: toFiniteNum(h.repairRate, base.home.repairRate, 0, 100),
                serviceCharge: toFiniteNum(h.serviceCharge, base.home.serviceCharge, 0),
                buyingCost: toFiniteNum(h.buyingCost, base.home.buyingCost, 0),
                sellingCostPct: toFiniteNum(h.sellingCostPct, base.home.sellingCostPct, 0, 100),
                renoCost: toFiniteNum(h.renoCost, base.home.renoCost, 0),
                postWorkValue: toFiniteNum(h.postWorkValue, base.home.postWorkValue, 0),
                overpayment: toFiniteNum(h.overpayment, base.home.overpayment, 0),
                lodger: {
                    active: toBool(hl.active, base.home.lodger.active),
                    income: toFiniteNum(hl.income, base.home.lodger.income, 0),
                    years: toFiniteNum(hl.years, base.home.lodger.years, 0, 100)
                },
                buyingCostDirty: toBool(h.buyingCostDirty, base.home.buyingCostDirty),
                postWorkValueDirty: toBool(h.postWorkValueDirty, base.home.postWorkValueDirty)
            },
            btl: {
                active: toBool(b.active, base.btl.active),
                price: toFiniteNum(b.price, base.btl.price, 0),
                depositPct: toFiniteNum(b.depositPct, base.btl.depositPct, 0, 100),
                term: toFiniteNum(b.term, base.btl.term, 1, 100),
                ratePersonal: toFiniteNum(b.ratePersonal, base.btl.ratePersonal, 0, 100),
                rateCompany: toFiniteNum(b.rateCompany, base.btl.rateCompany, 0, 100),
                repairRate: toFiniteNum(b.repairRate, base.btl.repairRate, 0, 100),
                serviceCharge: toFiniteNum(b.serviceCharge, base.btl.serviceCharge, 0),
                rentYield: toFiniteNum(b.rentYield, base.btl.rentYield, 0, 100),
                wrappers: {
                    personal: toBool(bw.personal, base.btl.wrappers.personal),
                    company: toBool(bw.company, base.btl.wrappers.company)
                },
                buyingCost: toFiniteNum(b.buyingCost, base.btl.buyingCost, 0),
                sellingCostPct: toFiniteNum(b.sellingCostPct, base.btl.sellingCostPct, 0, 100),
                overpayment: toFiniteNum(b.overpayment, base.btl.overpayment, 0),
                mortgageType: toEnum(b.mortgageType, ALLOWED_MORTGAGE_TYPES, base.btl.mortgageType)
            },
            settings: {
                taxYear: toEnum(s.taxYear, ALLOWED_TAX_YEARS, base.settings.taxYear),
                valuationMode: toEnum(s.valuationMode, ALLOWED_VALUATION_MODES, base.settings.valuationMode),
                stockCrash: toBool(s.stockCrash, base.settings.stockCrash),
                propCrash: toBool(s.propCrash, base.settings.propCrash),
                inflationAdjusted: toBool(s.inflationAdjusted, base.settings.inflationAdjusted)
            }
        };
    };

    const sanitizeSnapshot = (raw) => {
        if (!raw || typeof raw !== 'object' || !raw.i || typeof raw.i !== 'object') return null;
        const cleanLabel = String(raw.label ?? '').replace(/[<>]/g, '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Baseline';
        const cleanView = (raw.view && typeof raw.view === 'object') ? raw.view : {};
        const simYears = Math.round(toFiniteNum(cleanView.simYears, 10, 1, 40));
        const valuationMode = toEnum(cleanView.valuationMode, ALLOWED_VALUATION_MODES, 'liquid');
        const strategyCode = toEnum(raw.strategyCode, ALLOWED_STRATEGY_CODES, 'A');
        const savedAt = typeof raw.savedAt === 'string' ? raw.savedAt.slice(0, 40) : '';
        return {
            label: cleanLabel,
            savedAt,
            strategyCode,
            strategyName: STRATEGY_NAMES[strategyCode] || 'Rent',
            i: mergeWithDefaults(raw.i),
            view: { simYears, valuationMode }
        };
    };

    const createWizardState = (src) => {
        const isUkAvg = src.personal.stockGrowth === 7
            && src.personal.propertyGrowth === 3
            && src.personal.rent.inflation === 3
            && src.personal.budgetGrowth === 3;
        return {
            rentCurrent: src.personal.rent.current,
            liquidAssets: src.personal.liquidAssets,
            isaBalance: src.personal.isaBalance,
            monthlySavings: src.personal.monthlySavings,
            buyHome: Boolean(src.home.active),
            homePrice: src.home.price,
            homeDepositPct: src.home.depositPct,
            isFTB: Boolean(src.personal.isFTB),
            hasLodger: Boolean(src.home.lodger.active),
            lodgerIncome: src.home.lodger.income || 625,
            btlInterest: src.btl.active ? 'yes' : 'no',
            btlWrapper: (src.btl.wrappers.company && src.btl.wrappers.personal)
                ? 'both'
                : (src.btl.wrappers.company ? 'company' : 'personal'),
            btlPrice: src.btl.price,
            btlDepositPct: src.btl.depositPct,
            marketMode: isUkAvg ? 'averages' : 'custom',
            stockGrowth: src.personal.stockGrowth,
            propertyGrowth: src.personal.propertyGrowth,
            rentInflation: src.personal.rent.inflation,
            budgetGrowth: src.personal.budgetGrowth,
            taxBand: src.personal.taxBand,
            taxYear: src.settings.taxYear
        };
    };

    return {
        // View State
        simYears: 10,
        inspectorYear: 10,
        valuationMode: 'liquid',
        mobileTab: 'results', // 'results' | 'inputs'
        shareStatus: '', // '', 'copied', 'url-updated'
        shareStatusTimer: null,
        lockedBudget: true,
        ignoreWatch: false,

        // Strategy Scout Onboarding Wizard (Opt-in, Non-blocking)
        wizardOpen: false,
        wizardStep: 1,
        showScoutBanner: false,
        wizard: createWizardState(getDefaults()),

        // Scenario Snapshots (A/B Comparison Overlay)
        snapshot: null,
        snapshotLabelInput: '',
        snapshotSaveOpen: false,

        get copied() {
            return this.shareStatus === 'copied';
        },

        formatCurrency(val) {
            const rounded = Math.round(Number(val) || 0) || 0;
            if (rounded < 0) return `-£${Math.abs(rounded).toLocaleString()}`;
            return `£${rounded.toLocaleString()}`;
        },

        formatCurrencyK(val) {
            const num = Number(val) || 0;
            const roundedK = Math.round(num / 1000) || 0;
            if (roundedK < 0) return `-£${Math.abs(roundedK).toLocaleString()}k`;
            return `£${roundedK.toLocaleString()}k`;
        },

        formatShortfall(val) {
            const num = Math.max(0, Number(val) || 0);
            if (num > 0 && num < 1000) return `£${Math.round(num).toLocaleString()}`;
            return `£${Math.round(num / 1000).toLocaleString()}k`;
        },

        get taxConfig() {
            return (typeof Engine !== 'undefined' && Engine.getTaxConfig)
                ? Engine.getTaxConfig(this.i.settings.taxYear)
                : null;
        },
        
        get totalBudget() {
            return (this.i.personal.rent.current || 0) + (this.i.personal.monthlySavings || 0);
        },

        get homeDepositAmount() {
            return (this.i.home.price || 0) * ((this.i.home.depositPct || 0) / 100);
        },
        
        set homeDepositAmount(val) {
             const price = this.i.home.price || 0;
             if (price > 0) {
                 this.i.home.depositPct = (val / price) * 100;
             }
        },

        get btlRentAmount() {
            return ((this.i.btl.price || 0) * ((this.i.btl.rentYield || 0) / 100)) / 12;
        },
        
        set btlRentAmount(val) {
             const price = this.i.btl.price || 0;
             if (price > 0) {
                 this.i.btl.rentYield = ((val * 12) / price) * 100;
             }
        },
        
        // Audit State
        auditData: window.AuditLogic ? window.AuditLogic.dictionary : [],

        getProof(item) {
            if (!item || !item.explain) return '';
            try {
                return item.explain(this.i);
            } catch (e) {
                console.error("Audit Proof Error", e);
                return `<div class="text-red-600">Error: ${escapeHtml(e.message)}</div>`;
            }
        },
        
        // Data State (Asset Model)
        i: getDefaults(),
        
        results: null,
        matrix: null,
        matrixTimer: null,
        inputFocused: false, // For mobile sticky bar hiding
        
        applyState(nextState) {
            const merged = mergeWithDefaults(nextState);
            this.ignoreWatch = true;
            this.lockedTotal = (merged.personal.rent.current || 0) + (merged.personal.monthlySavings || 0);
            this.i = merged;
            if (this.$nextTick) {
                this.$nextTick(() => { this.ignoreWatch = false; });
            } else {
                this.ignoreWatch = false;
            }
        },

        applyPreset(type) {
            const defaults = getDefaults(); 
            // Preserve the user's selected tax regime across presets
            defaults.settings.taxYear = toEnum(this.i.settings.taxYear, ALLOWED_TAX_YEARS, '2026/27');
            // Reset common fields
            defaults.home.active = true;
            defaults.btl.active = false;
            defaults.personal.isFTB = true;

            if (type === 'nomad') {
                defaults.personal.rent.current = 800;
                defaults.personal.monthlySavings = 2000;
                defaults.personal.stockGrowth = 8.0;
                defaults.home.active = false; // Pure renter
            } else if (type === 'london') {
                defaults.personal.liquidAssets = 150000;
                defaults.personal.rent.current = 2200;
                defaults.personal.monthlySavings = 1500;
                defaults.home.price = 550000;
                defaults.home.depositPct = 20;
                defaults.home.buyingCost = 5000;
                defaults.home.buyingCostDirty = true;
            } else if (type === 'starter') {
                defaults.personal.liquidAssets = 30000;
                defaults.personal.rent.current = 1000;
                defaults.personal.monthlySavings = 800;
                defaults.home.price = 250000;
                defaults.home.depositPct = 10;
                defaults.home.lodger.active = true;
                defaults.home.lodger.income = 625; // Tax free limit
            } else if (type === 'landlord') {
                defaults.personal.liquidAssets = 150000;
                defaults.personal.taxBand = 'additional';
                defaults.btl.active = true;
                defaults.btl.price = 250000;
                defaults.btl.rentYield = 6.0;
            }
            defaults.home.postWorkValue = defaults.home.price;
            
            this.applyState(defaults);
            // No need to manually call calculate, the watcher will catch it.
        },

        async copyLink() {
            const shareData = {
                i: this.i,
                view: {
                    simYears: this.simYears,
                    inspectorYear: this.inspectorYear,
                    valuationMode: this.valuationMode
                }
            };
            const json = JSON.stringify(shareData);
            const b64 = encodeBase64Utf8(json);
            const url = new URL(window.location);
            url.searchParams.set('data', b64);

            if (this.shareStatusTimer) {
                clearTimeout(this.shareStatusTimer);
                this.shareStatusTimer = null;
            }
            
            try {
                await navigator.clipboard.writeText(url.toString());
                this.shareStatus = 'copied';
                this.shareStatusTimer = setTimeout(() => { this.shareStatus = ''; this.shareStatusTimer = null; }, 2000);
            } catch (err) {
                console.error('Failed to copy: ', err);
                try {
                    if (window.history && window.history.replaceState) {
                        window.history.replaceState(null, '', url.toString());
                    }
                } catch (_) {
                    // Ignore SecurityError when opened via file://
                }
                this.shareStatus = 'url-updated';
                this.shareStatusTimer = setTimeout(() => { this.shareStatus = ''; this.shareStatusTimer = null; }, 2500);
            }
        },

        init() {
            console.log('App v2026.4.0 Loaded - UK 2026/27 & 2027/28 Tax Rules Active');
            // Priority 1: Load from URL (Share Link)
            const params = new URLSearchParams(window.location.search);
            const hasUrlData = params.has('data');
            if (hasUrlData) {
                try {
                    const json = decodeBase64Utf8(params.get('data'));
                    const parsed = JSON.parse(json);
                    
                    // Backward Compatibility: Old links just stored 'i' directly
                    if (parsed && typeof parsed === 'object' && parsed.personal) {
                        this.i = mergeWithDefaults(parsed);
                        this.valuationMode = this.i.settings.valuationMode;
                    } 
                    // New Format: Includes view state
                    else if (parsed && typeof parsed === 'object' && parsed.i) {
                        this.i = mergeWithDefaults(parsed.i);
                        if (parsed.view && typeof parsed.view === 'object') {
                            const rawSim = toFiniteNum(parsed.view.simYears, this.simYears, 1, 40);
                            this.simYears = Math.round(rawSim);
                            const rawInsp = toFiniteNum(parsed.view.inspectorYear, Math.min(this.inspectorYear, this.simYears), 1, this.simYears);
                            this.inspectorYear = Math.round(rawInsp);
                            this.valuationMode = toEnum(parsed.view.valuationMode, ALLOWED_VALUATION_MODES, this.valuationMode);
                        }
                    }
                } catch(e) { console.error("URL Load Error", e); }
            } 
            // Priority 2: Load from LocalStorage
            let hasSavedData = false;
            if (!hasUrlData) {
                const saved = safeStorageGet('rentVsBuyData_v3');
                hasSavedData = Boolean(saved);
                if (saved) { try { const parsed = JSON.parse(saved); if(parsed && parsed.personal) this.i = mergeWithDefaults(parsed); } catch(e){} }
            }

            // Load persisted Scenario Snapshot (strictly sanitized)
            const savedSnap = safeStorageGet(SNAPSHOT_STORAGE_KEY);
            if (savedSnap) {
                try {
                    const parsedSnap = sanitizeSnapshot(JSON.parse(savedSnap));
                    if (parsedSnap) {
                        this.snapshot = parsedSnap;
                        this.computeSnapshotCache();
                    }
                } catch {
                    this.snapshot = null;
                    snapshotCache = null;
                    snapshotCacheInfl = null;
                    snapshotCacheInflRate = null;
                }
            }

            // Show non-blocking Strategy Scout CTA banner only for fresh visits without share links
            const scoutDismissed = safeStorageGet(SCOUT_DISMISSED_KEY) === '1';
            this.showScoutBanner = !hasUrlData && !scoutDismissed && !hasSavedData;
            
            this.lockedTotal = this.i.personal.rent.current + this.i.personal.monthlySavings;

            if (this.$watch) {
                this.$watch('i', () => { 
                    this.calculate(); 
                    this.save();
                    this.calculateMatrixDebounced();
                }, { deep: true });
                this.$watch('i.settings.inflationAdjusted', () => {
                    if (this.snapshot) this.computeSnapshotCache();
                    this.updateCharts();
                });
                this.$watch('i.personal.rent.inflation', () => {
                    if (this.snapshot && this.i.settings.inflationAdjusted) {
                        this.computeSnapshotCache();
                        this.updateCharts();
                    }
                });
                this.$watch('simYears', (val) => { 
                    this.inspectorYear = val; // Sync inspector to new max year
                    this.updateCharts(); 
                    this.calculateMatrixDebounced(); 
                });
                
                // Smart Sync: Update Post-Work Value & Buying Costs if not manually customized
                this.$watch('i.home.price', (val) => {
                    if (this.ignoreWatch) return;
                    if (!this.i.home.postWorkValueDirty) {
                        this.i.home.postWorkValue = val;
                    }
                    if (!this.i.home.buyingCostDirty) {
                        this.i.home.buyingCost = Math.round(val * 0.015);
                    }
                });

                // Budget Lock Logic
                this.$watch('i.personal.rent.current', (val, old) => {
                    if (this.lockedBudget && old !== undefined) {
                        if (this.ignoreWatch) return;
                        this.ignoreWatch = true;
                        let newSavings = this.lockedTotal - val;
                        if (newSavings < 0) {
                            newSavings = 0;
                            this.lockedTotal = val; // expand budget
                        }
                        this.i.personal.monthlySavings = newSavings;
                        setTimeout(() => { this.ignoreWatch = false; }, 0);
                    } else if (!this.lockedBudget) {
                        this.lockedTotal = val + this.i.personal.monthlySavings;
                    }
                });

                this.$watch('i.personal.monthlySavings', (val, old) => {
                    if (this.lockedBudget && old !== undefined) {
                        if (this.ignoreWatch) return;
                        this.ignoreWatch = true;
                        let newRent = this.lockedTotal - val;
                        if (newRent < 0) {
                            newRent = 0;
                            this.lockedTotal = val; // expand budget
                        }
                        this.i.personal.rent.current = newRent;
                        setTimeout(() => { this.ignoreWatch = false; }, 0);
                    } else if (!this.lockedBudget) {
                        this.lockedTotal = val + this.i.personal.rent.current;
                    }
                });
                
                this.$watch('lockedBudget', (val) => {
                    if (val) {
                        this.lockedTotal = this.i.personal.rent.current + this.i.personal.monthlySavings;
                    }
                });

                this.$watch('inspectorYear', () => this.updateCharts());
                this.$watch('valuationMode', () => { this.updateCharts(); this.calculateMatrixDebounced(); });
            }
            
            if (this.$nextTick) {
                this.$nextTick(() => { this.calculate(); this.calculateMatrix(); });
            } else {
                this.calculate(); this.calculateMatrix(); 
            }

            // Keyboard detection for Mobile Sticky Bar
            window.addEventListener('focusin', (e) => {
                if (['INPUT', 'SELECT'].includes(e.target.tagName)) this.inputFocused = true;
                const tip = e.target && e.target.closest ? e.target.closest('.has-tooltip') : null;
                if (tip) tip.removeAttribute('data-dismissed');
            });
            window.addEventListener('focusout', (e) => {
                this.inputFocused = false;
                const tip = e.target && e.target.closest ? e.target.closest('.has-tooltip') : null;
                if (tip) tip.removeAttribute('data-dismissed');
            });

            // Touch / click / keyboard support for accessible tooltips (WCAG 1.4.13 dismissible)
            if (typeof document !== 'undefined' && document.addEventListener) {
                const closeAllTooltips = () => {
                    if (!document.querySelectorAll) return;
                    document.querySelectorAll('.has-tooltip[data-open="true"]').forEach(el => {
                        el.removeAttribute('data-open');
                    });
                };
                document.addEventListener('click', (e) => {
                    const tip = e.target && e.target.closest ? e.target.closest('.has-tooltip') : null;
                    if (!tip) {
                        closeAllTooltips();
                        return;
                    }
                    // Allow inner checkbox / button toggles to work without forcing the tooltip open
                    if (e.target.tagName === 'INPUT' || e.target.closest('button') || tip.htmlFor) {
                        tip.setAttribute('data-dismissed', 'true');
                        tip.removeAttribute('data-open');
                        return;
                    }
                    const wasOpen = tip.getAttribute('data-open') === 'true';
                    closeAllTooltips();
                    tip.removeAttribute('data-dismissed');
                    if (!wasOpen) tip.setAttribute('data-open', 'true');
                });
                document.addEventListener('pointerleave', (e) => {
                    if (e.target && e.target.matches && e.target.matches('.has-tooltip[data-dismissed="true"]')) {
                        e.target.removeAttribute('data-dismissed');
                    }
                }, true);
                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape' && document.querySelectorAll) {
                        document.querySelectorAll('.has-tooltip').forEach(el => {
                            if (el.getAttribute('data-open') === 'true' || el.matches(':hover') || el.matches(':focus-within')) {
                                el.removeAttribute('data-open');
                                el.setAttribute('data-dismissed', 'true');
                            }
                        });
                    }
                });
            }
        },

        setMobileTab(tab) {
            this.mobileTab = (tab === 'inputs') ? 'inputs' : 'results';
            if (this.mobileTab === 'results') {
                const refresh = () => {
                    if (nwChart && nwChart.resize) nwChart.resize();
                    if (dmChart && dmChart.resize) dmChart.resize();
                    this.updateCharts();
                };
                if (this.$nextTick) {
                    this.$nextTick(refresh);
                } else {
                    refresh();
                }
            }
        },
        
        scrollToCharts() {
            this.setMobileTab('results');
            const scroll = () => {
                if (typeof document === 'undefined' || !document.getElementById) return;
                const chart = document.getElementById('netWorthChart');
                if (chart) chart.scrollIntoView({ behavior: 'smooth', block: 'center' });
            };
            if (this.$nextTick) {
                this.$nextTick(scroll);
            } else {
                scroll();
            }
        },

        // --- Strategy Scout Onboarding Wizard ---
        openWizard() {
            if (typeof document !== 'undefined') {
                wizardOpenerEl = document.activeElement || null;
            }
            this.wizard = createWizardState(this.i);
            this.wizardStep = 1;
            this.wizardOpen = true;
            const focusFirst = () => {
                if (typeof document === 'undefined' || !document.getElementById) return;
                const first = document.getElementById('wiz-rent') || document.getElementById('wizard-close-btn');
                if (first && first.focus) first.focus();
            };
            if (this.$nextTick) {
                this.$nextTick(focusFirst);
            } else {
                focusFirst();
            }
        },

        closeWizard() {
            this.wizardOpen = false;
            const opener = wizardOpenerEl;
            wizardOpenerEl = null;
            if (opener && opener.focus) {
                const restore = () => { try { opener.focus(); } catch {} };
                if (this.$nextTick) this.$nextTick(restore);
                else restore();
            }
        },

        trapWizardFocus(event) {
            if (!this.wizardOpen || !event || event.key !== 'Tab' || typeof document === 'undefined') return;
            const dialog = document.getElementById ? document.getElementById('wizard-dialog') : null;
            if (!dialog || !dialog.querySelectorAll) return;
            const focusables = Array.from(dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
                .filter(el => el.offsetParent !== null);
            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        },

        dismissScoutBanner() {
            this.showScoutBanner = false;
            safeStorageSet(SCOUT_DISMISSED_KEY, '1');
        },

        wizardNext() {
            if (this.wizardStep < 4) this.wizardStep += 1;
        },

        wizardBack() {
            if (this.wizardStep > 1) this.wizardStep -= 1;
        },

        setWizardMarketMode(mode) {
            this.wizard.marketMode = (mode === 'custom') ? 'custom' : 'averages';
            if (this.wizard.marketMode === 'averages') {
                this.wizard.stockGrowth = 7.0;
                this.wizard.propertyGrowth = 3.0;
                this.wizard.rentInflation = 3.0;
                this.wizard.budgetGrowth = 3.0;
            }
        },

        completeWizard() {
            const w = this.wizard;
            const next = mergeWithDefaults(JSON.parse(JSON.stringify(this.i)));

            // Step 1: Basics
            const liquid = toFiniteNum(w.liquidAssets, next.personal.liquidAssets, 0);
            next.personal.rent.current = toFiniteNum(w.rentCurrent, next.personal.rent.current, 0);
            next.personal.liquidAssets = liquid;
            next.personal.isaBalance = Math.min(liquid, toFiniteNum(w.isaBalance, 0, 0));
            next.personal.monthlySavings = toFiniteNum(w.monthlySavings, next.personal.monthlySavings, 0);

            // Step 2: Primary Residence
            next.home.active = Boolean(w.buyHome);
            if (next.home.active) {
                const newHomePrice = toFiniteNum(w.homePrice, next.home.price, 0);
                if (newHomePrice !== this.i.home.price) {
                    next.home.buyingCost = Math.round(newHomePrice * 0.015);
                    next.home.buyingCostDirty = false;
                    next.home.postWorkValue = newHomePrice;
                    next.home.postWorkValueDirty = false;
                }
                next.home.price = newHomePrice;
                next.home.depositPct = toFiniteNum(w.homeDepositPct, next.home.depositPct, 0, 100);
                next.personal.isFTB = Boolean(w.isFTB);
                next.home.lodger.active = Boolean(w.hasLodger);
                if (w.hasLodger) {
                    next.home.lodger.income = toFiniteNum(w.lodgerIncome, 625, 0);
                }
            } else {
                next.home.lodger.active = false;
            }

            // Step 3: Buy-to-Let Discovery
            const btlEnabled = w.btlInterest === 'yes' || w.btlInterest === 'maybe';
            next.btl.active = btlEnabled;
            if (btlEnabled) {
                next.btl.price = toFiniteNum(w.btlPrice, next.btl.price, 0);
                next.btl.depositPct = toFiniteNum(w.btlDepositPct, next.btl.depositPct, 0, 100);
                if (w.btlWrapper === 'both') {
                    next.btl.wrappers = { company: true, personal: true };
                } else if (w.btlWrapper === 'company') {
                    next.btl.wrappers = { company: true, personal: false };
                } else {
                    next.btl.wrappers = { company: false, personal: true };
                }
            }

            // Step 4: Market Assumptions & Tax
            if (w.marketMode === 'averages') {
                next.personal.stockGrowth = 7.0;
                next.personal.propertyGrowth = 3.0;
                next.personal.rent.inflation = 3.0;
                next.personal.budgetGrowth = 3.0;
            } else {
                next.personal.stockGrowth = toFiniteNum(w.stockGrowth, 7.0, -99, 100);
                next.personal.propertyGrowth = toFiniteNum(w.propertyGrowth, 3.0, -99, 100);
                next.personal.rent.inflation = toFiniteNum(w.rentInflation, 3.0, -99, 100);
                next.personal.budgetGrowth = toFiniteNum(w.budgetGrowth, 3.0, -99, 100);
            }
            next.personal.taxBand = toEnum(w.taxBand, ALLOWED_TAX_BANDS, next.personal.taxBand);
            next.settings.taxYear = toEnum(w.taxYear, ALLOWED_TAX_YEARS, next.settings.taxYear);

            this.applyState(next);
            this.calculate();
            this.save();
            this.calculateMatrixDebounced();
            this.wizardOpen = false;
            this.dismissScoutBanner();
            this.setMobileTab('results');
        },

        // --- Scenario Snapshots (A/B Comparison Overlay) ---
        openSnapshotSave() {
            this.snapshotSaveOpen = true;
            const focusInput = () => {
                if (typeof document === 'undefined' || !document.getElementById) return;
                const el = document.getElementById('input-snapshot-label');
                if (el && el.focus) el.focus();
            };
            if (this.$nextTick) this.$nextTick(focusInput);
            else focusInput();
        },

        computeSnapshotCache() {
            if (!this.snapshot) {
                snapshotCache = null;
                snapshotCacheInfl = null;
                snapshotCacheInflRate = null;
                return null;
            }
            try {
                const payload = JSON.parse(JSON.stringify(this.snapshot.i));
                const inflAdj = Boolean(this.i.settings.inflationAdjusted);
                const inflRate = toFiniteNum(this.i.personal.rent.inflation, 3, -99, 100);
                // Keep snapshot comparison aligned with current Real Terms toggle & deflator for apples-to-apples today's money
                payload.settings.valuationMode = this.valuationMode;
                let res = Engine.simulateStrategies(payload);
                if (inflAdj) {
                    res = Engine.adjustForInflation(res, inflRate);
                }
                snapshotCache = res;
                snapshotCacheInfl = inflAdj;
                snapshotCacheInflRate = inflRate;
                return res;
            } catch (e) {
                console.error('Snapshot Sim Error', e);
                snapshotCache = null;
                snapshotCacheInfl = null;
                snapshotCacheInflRate = null;
                return null;
            }
        },

        getActiveStrategyList(r, idx) {
            if (!r) return [];
            const activeCheck = (code) => {
                if (code === 'A') return true;
                if (code === 'B') return r.possibleB && this.i.home.active;
                if (code === 'C') return r.possibleB && this.i.home.active && this.i.home.lodger.active;
                if (code === 'D') return r.possibleD && this.i.btl.active && this.i.btl.wrappers.company;
                if (code === 'E') return r.possibleE && this.i.btl.active && this.i.btl.wrappers.personal;
                if (code === 'F') return r.possibleF && this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company;
                return false;
            };
            const map = { A: r.stratA, B: r.stratB, C: r.stratC, D: r.stratD, E: r.stratE, F: r.stratF };
            return ALLOWED_STRATEGY_CODES
                .filter(code => activeCheck(code) && map[code])
                .map(code => ({ code, name: STRATEGY_NAMES[code], strat: map[code], val: this.getNW(map[code], idx) }))
                .filter(item => Number.isFinite(item.val));
        },

        saveSnapshot(customLabel) {
            if (!this.results) this.calculate();
            const idx = Math.max(0, Math.min(39, (Number(this.inspectorYear) || 1) - 1));
            const ranked = this.getActiveStrategyList(this.results, idx).sort((a, b) => b.val - a.val);
            const winnerCode = ranked.length > 0 ? ranked[0].code : 'A';
            const rawLabel = (customLabel !== undefined ? customLabel : this.snapshotLabelInput);
            const cleanLabel = String(rawLabel || '').replace(/[<>]/g, '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || `Baseline (${this.i.settings.taxYear})`;

            this.snapshot = sanitizeSnapshot({
                label: cleanLabel,
                savedAt: new Date().toISOString(),
                strategyCode: winnerCode,
                i: JSON.parse(JSON.stringify(this.i)),
                view: { simYears: this.simYears, valuationMode: this.valuationMode }
            });
            this.snapshotLabelInput = '';
            this.snapshotSaveOpen = false;
            safeStorageSet(SNAPSHOT_STORAGE_KEY, JSON.stringify(this.snapshot));
            this.computeSnapshotCache();
            this.updateCharts();
        },

        loadSnapshot() {
            if (!this.snapshot) return;
            this.valuationMode = this.snapshot.view.valuationMode;
            this.simYears = this.snapshot.view.simYears;
            this.inspectorYear = this.snapshot.view.simYears;
            this.applyState(JSON.parse(JSON.stringify(this.snapshot.i)));
            this.calculate();
            this.save();
            this.calculateMatrixDebounced();
        },

        clearSnapshot() {
            this.snapshot = null;
            this.snapshotSaveOpen = false;
            snapshotCache = null;
            snapshotCacheInfl = null;
            snapshotCacheInflRate = null;
            safeStorageRemove(SNAPSHOT_STORAGE_KEY);
            this.updateCharts();
        },

        getSnapshotSeries(len) {
            if (!this.snapshot) return null;
            const currentInfl = Boolean(this.i.settings.inflationAdjusted);
            const currentInflRate = toFiniteNum(this.i.personal.rent.inflation, 3, -99, 100);
            if (!snapshotCache || snapshotCacheInfl !== currentInfl || (currentInfl && snapshotCacheInflRate !== currentInflRate)) {
                this.computeSnapshotCache();
            }
            if (!snapshotCache) return null;
            const possibleMap = {
                A: true,
                B: Boolean(snapshotCache.possibleB),
                C: Boolean(snapshotCache.possibleB),
                D: Boolean(snapshotCache.possibleD),
                E: Boolean(snapshotCache.possibleE),
                F: Boolean(snapshotCache.possibleF)
            };
            const stratMap = {
                A: snapshotCache.stratA,
                B: snapshotCache.stratB,
                C: snapshotCache.stratC,
                D: snapshotCache.stratD,
                E: snapshotCache.stratE,
                F: snapshotCache.stratF
            };
            const code = this.snapshot.strategyCode;
            const target = (possibleMap[code] && stratMap[code]) ? stratMap[code] : snapshotCache.stratA;
            if (!target) return null;
            const arr = this.valuationMode === 'gross' ? target.netWorth : target.netWorthLiquid;
            return Array.isArray(arr) ? arr.slice(0, len) : null;
        },

        get snapshotComparison() {
            if (!this.snapshot || !this.results) return null;
            const idx = Math.max(0, Math.min(39, (Number(this.inspectorYear) || 1) - 1));
            const snapSeries = this.getSnapshotSeries(idx + 1);
            if (!snapSeries || snapSeries[idx] === undefined) return null;
            const snapVal = snapSeries[idx];

            const activeList = this.getActiveStrategyList(this.results, idx);
            if (activeList.length === 0) return null;
            const match = activeList.find(s => s.code === this.snapshot.strategyCode);
            const sorted = [...activeList].sort((a, b) => b.val - a.val);
            const current = match || sorted[0];
            const diff = current.val - snapVal;
            const roundedDiffK = Math.round(diff / 1000) || 0;

            return {
                label: this.snapshot.label,
                snapshotStrategyName: this.snapshot.strategyName,
                currentStrategyName: current.name,
                isSameStrategy: Boolean(match),
                year: idx + 1,
                snapshotVal: snapVal,
                currentVal: current.val,
                diff,
                diffFormatted: `${roundedDiffK > 0 ? '+' : ''}${this.formatCurrencyK(diff)}`,
                diffClass: roundedDiffK > 0 ? 'bg-emerald-100 text-emerald-800' : (roundedDiffK < 0 ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-700')
            };
        },

        get miniResult() {
            if (!this.results) return null;
            const idx = this.inspectorYear - 1;
            const r = this.results;
            
            // 1. Gather active strategies
            const strats = [
                {name: 'Rent', val: this.getNW(r.stratA, idx), type: 'Rent', color: STRATEGY_BAR_CLASSES.A, icon: '🏖️'},
                {name: 'Buy Home', val: (r.possibleB && this.i.home.active) ? this.getNW(r.stratB, idx) : -Infinity, type: 'Buy', color: STRATEGY_BAR_CLASSES.B, icon: '🏠'},
                {name: 'Lodger', val: (r.possibleB && this.i.home.active && this.i.home.lodger.active) ? this.getNW(r.stratC, idx) : -Infinity, type: 'Buy', color: STRATEGY_BAR_CLASSES.C, icon: '🏠'},
                {name: 'BTL (Co)', val: (r.possibleD && this.i.btl.active && this.i.btl.wrappers.company) ? this.getNW(r.stratD, idx) : -Infinity, type: 'Buy', color: STRATEGY_BAR_CLASSES.D, icon: '🏗️'},
                {name: 'BTL (Pers)', val: (r.possibleE && this.i.btl.active && this.i.btl.wrappers.personal) ? this.getNW(r.stratE, idx) : -Infinity, type: 'Buy', color: STRATEGY_BAR_CLASSES.E, icon: '🏗️'},
                {name: 'Home+BTL', val: (r.possibleF && this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company) ? this.getNW(r.stratF, idx) : -Infinity, type: 'Buy', color: STRATEGY_BAR_CLASSES.F, icon: '🚀'}
            ].filter(s => s.val > -Infinity);

            if (strats.length === 0) return null;

            // 2. Sort by Net Worth
            strats.sort((a,b) => b.val - a.val);
            const winner = strats[0];
            
            // 3. Find Comparison (Runner Up)
            // If Rent wins, compare to best Buy. If Buy wins, compare to Rent.
            let runnerUp;
            if (winner.type === 'Rent') {
                runnerUp = strats.find(s => s.type !== 'Rent'); // Best Buy option
                if (!runnerUp) runnerUp = strats[1]; // Fallback
            } else {
                runnerUp = strats.find(s => s.name === 'Rent'); // Compare to Rent Baseline
            }

            // 4. Calculate Diff
            if (!runnerUp) {
                return {
                    winnerName: winner.name,
                    diffValue: this.formatCurrencyK(winner.val),
                    diffPrefix: '',
                    diffLabel: `Year ${this.inspectorYear} net worth`,
                    colorClass: winner.color,
                    icon: winner.icon
                };
            }
            const diff = winner.val - runnerUp.val;
            
            return {
                winnerName: winner.name,
                diffValue: this.formatCurrencyK(diff),
                diffPrefix: '+',
                diffLabel: 'wealthier',
                colorClass: winner.color,
                icon: winner.icon
            };
        },

        calculateMatrixDebounced() {
            if (this.matrixTimer) clearTimeout(this.matrixTimer);
            this.matrixTimer = setTimeout(() => { this.calculateMatrix(); }, 500);
        },

        calculateMatrix() {
            if (!this.i.home.active || !this.results || !this.results.possibleB) {
                this.matrix = null;
                return;
            }
            try {
                this.matrix = Engine.calculateSensitivityMatrix(this.payload, this.simYears);
            } catch(e) { console.error("Matrix Error", e); }
        },
        
        get payload() {
            const copy = JSON.parse(JSON.stringify(this.i));
            copy.settings.valuationMode = this.valuationMode; 
            return copy;
        },
        
        get errors() {
            const errs = [];
            const P = this.i.personal;
            const taxYear = this.i.settings.taxYear || '2026/27';
            if (P.isaBalance > P.liquidAssets) {
                errs.push('ISA balance exceeds Total Liquid Assets');
            }

            let homeUpfront = 0;
            if (this.i.home.active) {
                const H = this.i.home;
                const stamp = Engine.calculateStampDuty(H.price, 'personal', P.isFTB, taxYear);
                homeUpfront = (H.price * H.depositPct / 100) + stamp + H.buyingCost + H.renoCost;
                if (homeUpfront > P.liquidAssets) {
                    errs.push(`Insufficient funds for Home (Need £${Math.round(homeUpfront / 1000)}k)`);
                }
            }

            if (this.i.btl.active && (this.i.btl.wrappers.company || this.i.btl.wrappers.personal)) {
                const B = this.i.btl;
                const stampType = B.wrappers.company ? 'company' : 'additional';
                const btlStamp = Engine.calculateStampDuty(B.price, stampType, false, taxYear);
                const btlUpfront = (B.price * B.depositPct / 100) + btlStamp + (B.buyingCost ?? 2000);
                if (btlUpfront > P.liquidAssets) {
                    errs.push(`Insufficient funds for BTL (Need £${Math.round(btlUpfront / 1000)}k)`);
                } else if (this.i.home.active && B.wrappers.company && (homeUpfront + btlUpfront) > P.liquidAssets) {
                    errs.push(`Insufficient funds for Home + BTL combo (Need £${Math.round((homeUpfront + btlUpfront) / 1000)}k)`);
                }
            }
            return errs;
        },

        get cashflowWarnings() {
            if (!this.results) return [];
            const r = this.results;
            const idx = this.simYears - 1;
            const active = [
                { name: 'Rent', s: r.stratA, show: true },
                { name: 'Buy Home', s: r.stratB, show: r.possibleB && this.i.home.active },
                { name: 'Buy Home + Lodger', s: r.stratC, show: r.possibleB && this.i.home.active && this.i.home.lodger.active },
                { name: 'BTL (Ltd Co)', s: r.stratD, show: r.possibleD && this.i.btl.active && this.i.btl.wrappers.company },
                { name: 'BTL (Personal)', s: r.stratE, show: r.possibleE && this.i.btl.active && this.i.btl.wrappers.personal },
                { name: 'Home + BTL', s: r.stratF, show: r.possibleF && this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company }
            ].filter(item => item.show && item.s && Array.isArray(item.s.shortfallHistory));

            const warnings = [];
            active.forEach(({ name, s }) => {
                const shortfall = s.shortfallHistory[idx] || 0;
                const peakShortfall = Array.isArray(s.peakShortfallHistory) ? (s.peakShortfallHistory[idx] || 0) : shortfall;
                const firstYr = s.firstShortfallYear || this.simYears;
                if (shortfall >= 1) {
                    warnings.push(`${name} runs out of monthly budget in Year ${firstYr} (${this.formatShortfall(shortfall)} unfunded by Year ${this.simYears}).`);
                } else if (peakShortfall >= 1) {
                    warnings.push(`${name} ran out of monthly budget in Year ${firstYr} (peaked at ${this.formatShortfall(peakShortfall)}, later repaid by Year ${this.simYears}).`);
                }

                const coShortfall = Array.isArray(s.coShortfallHistory) ? (s.coShortfallHistory[idx] || 0) : 0;
                const peakCoShortfall = Array.isArray(s.peakCoShortfallHistory) ? (s.peakCoShortfallHistory[idx] || 0) : coShortfall;
                const firstCoYr = s.firstCoShortfallYear || this.simYears;
                if (coShortfall >= 1) {
                    warnings.push(`${name} company cashflow turns negative in Year ${firstCoYr} (${this.formatShortfall(coShortfall)} company deficit by Year ${this.simYears} — requires director cash injection).`);
                } else if (peakCoShortfall >= 1) {
                    warnings.push(`${name} company cashflow dipped negative in Year ${firstCoYr} (peaked at ${this.formatShortfall(peakCoShortfall)}, later covered by Year ${this.simYears}).`);
                }
            });
            return warnings;
        },

        get homeStats() {
            const def = { stamp: 0, upfront: 0, mortgage: 0, debt: 0 };
            if (!this.i.home.active) return def;

            const H = this.i.home; const P = this.i.personal;
            const taxYear = this.i.settings.taxYear || '2026/27';
            const stamp = Engine.calculateStampDuty(H.price, 'personal', P.isFTB, taxYear);
            const deposit = H.price * (H.depositPct / 100);
            const upfront = deposit + stamp + H.buyingCost + H.renoCost;
            const debt = H.price - deposit;
            const mortgage = Engine.calculateMortgage(debt, H.rate, H.term);
            return { stamp, upfront, mortgage, debt };
        },

        get btlStats() {
            const def = { stamp: 0, upfront: 0, mortgage: 0, rent: 0, debt: 0 };
            if (!this.i.btl.active) return def;

            const B = this.i.btl;
            const taxYear = this.i.settings.taxYear || '2026/27';
            const stampType = B.wrappers.company ? 'company' : 'additional';
            const stamp = Engine.calculateStampDuty(B.price, stampType, false, taxYear);
            const deposit = B.price * (B.depositPct / 100);
            const upfront = deposit + stamp + (B.buyingCost ?? 2000);
            const debt = B.price - deposit;
            const rate = B.wrappers.company ? B.rateCompany : B.ratePersonal; 
            
            let mortgage;
            if (B.mortgageType === 'interestOnly') {
                mortgage = debt * (rate / 1200);
            } else {
                mortgage = Engine.calculateMortgage(debt, rate, B.term);
            }

            const rent = (B.price * (B.rentYield/100)) / 12;
            return { stamp, upfront, mortgage, rent, debt };
        },

        getNW(s, idx) {
            if (!s) return -Infinity;
            const arr = (this.valuationMode === 'gross') ? s.netWorth : s.netWorthLiquid;
            return arr ? (arr[idx] || 0) : 0;
        },

        get breakEven() {
            if (!this.results || !this.i.home.active || !this.results.possibleB) return null;
            const r = this.results;
            
            for (let i = 0; i < this.simYears; i++) {
                if (this.getNW(r.stratB, i) > this.getNW(r.stratA, i)) return i + 1;
            }
            return null;
        },

        getYear1CashFlows() {
            if (!this.results) return [];
            const P = this.i.personal;
            const H = this.i.home;
            const taxYear = this.i.settings.taxYear || '2026/27';
            const totalBudget = P.monthlySavings + P.rent.current;
            
            const flows = [];

            // Rent
            const rentCost = P.rent.current;
            flows.push({ n: 'Rent', cost: rentCost, save: Math.max(0, totalBudget - rentCost), type: 'Rent' });

            if (this.i.home.active && this.results.possibleB) {
                // Buy Home (matching engine.js postWorkValue & overpayment)
                const homeVal = H.renoCost > 0 ? (H.postWorkValue || H.price + H.renoCost) : H.price;
                const buyMaint = (homeVal * H.repairRate / 100 / 12) + (H.serviceCharge / 12);
                const buyStep = Engine.calculateMortgageStep(
                    this.homeStats.debt,
                    H.rate,
                    this.homeStats.mortgage,
                    Math.max(0, Number(H.overpayment) || 0)
                );
                const buyCost = buyStep.totalPaid + buyMaint;
                flows.push({ n: 'Buy Home', cost: buyCost, save: Math.max(0, totalBudget - buyCost), type: 'Buy' });

                // Buy + Lodger (matching engine.js Rent-a-Room limit, propertyIncome tax, and duration)
                if (H.lodger.active) {
                    let netLodger = 0;
                    if ((Number(H.lodger.years) || 0) >= 1) {
                        const l = Number(H.lodger.income) || 0;
                        const cfg = Engine.getTaxConfig(taxYear);
                        const rates = Engine.getTaxRates(P.taxBand, taxYear);
                        const taxable = l * 12 > cfg.rentARoomLimit ? (l - cfg.rentARoomLimit / 12) : 0;
                        const tax = Math.max(0, taxable * rates.propertyIncome);
                        netLodger = l - tax;
                    }
                    const lCost = buyCost - netLodger;
                    flows.push({ n: 'Buy + Lodger', cost: lCost, save: Math.max(0, totalBudget - lCost), type: 'Buy' });
                }
            }
            return flows;
        },

        get narrativeHTML() {
            if (!this.results) return '';
            const r = this.results;
            const idx = this.inspectorYear - 1;
            
            const strats = [
                {name: 'Renting', s: r.stratA, type: 'Rent', active: true},
                {name: 'Buying a Home', s: r.stratB, type: 'Buy', active: this.i.home.active && r.possibleB},
                {name: 'Buying & Lodger', s: r.stratC, type: 'Buy', active: this.i.home.active && this.i.home.lodger.active && r.possibleB},
                {name: 'BTL (Company)', s: r.stratD, type: 'Inv', active: this.i.btl.active && this.i.btl.wrappers.company && r.possibleD},
                {name: 'BTL (Personal)', s: r.stratE, type: 'Inv', active: this.i.btl.active && this.i.btl.wrappers.personal && r.possibleE},
                {name: 'Home + BTL', s: r.stratF, type: 'Mix', active: this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company && r.possibleF}
            ].filter(x => x.active).map(x => ({...x, nw: this.getNW(x.s, idx)}));
            
            strats.sort((a,b) => b.nw - a.nw);
            const winner = strats[0];
            const runnerUp = strats.length > 1 ? strats[1] : null; 
            
            let baseline = null;
            if (winner.type === 'Rent') {
                baseline = runnerUp; 
            } else {
                baseline = strats.find(s => s.type === 'Rent'); 
            }

            const fmt = (v) => `<strong>${this.formatCurrency(v)}</strong>`;
            const fmtK = (v) => `<strong>${this.formatCurrencyK(v)}</strong>`;

            // --- Cash Flow Table Generation ---
            let cashFlowTable = '';
            const flows = this.getYear1CashFlows();
            
            if (flows.length > 1) { // Only show if we have comparison
                const totalBudget = this.i.personal.monthlySavings + this.i.personal.rent.current;
                cashFlowTable = `<div class="mb-4 overflow-hidden border border-gray-200 rounded-lg">
                    <div class="bg-gray-50 px-3 py-2 text-xs font-bold text-gray-500 uppercase tracking-wider">Monthly Cash Flow Breakdown (Year 1)</div>
                    <table class="w-full text-sm text-left">
                        <thead class="bg-white border-b border-gray-100 text-gray-500 font-medium">
                            <tr><th class="px-3 py-2">Strategy</th><th class="px-3 py-2">Net Housing Cost</th><th class="px-3 py-2 text-right text-green-700">Investable Surplus</th></tr>
                        </thead>
                        <tbody class="divide-y divide-gray-100 bg-white">
                            ${flows.map(row => `
                                <tr>
                                    <td class="px-3 py-2 font-medium text-gray-700">${row.n}</td>
                                    <td class="px-3 py-2 text-gray-600">${this.formatCurrency(row.cost)}</td>
                                    <td class="px-3 py-2 text-right font-bold text-green-700">${this.formatCurrency(row.save)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <div class="bg-gray-50 px-3 py-2 text-[10px] text-gray-400 space-y-1">
                        <p><strong>* Year 1 Snapshot:</strong> Surplus = Total Budget (${this.formatCurrency(totalBudget)}) - Housing Cost. This surplus is automatically invested in the stock market.</p>
                        <p><strong>Note:</strong> Rent and maintenance costs increase with inflation over time, while mortgage payments remain fixed. This causes the homeowner's cash flow to typically improve relative to renting as the simulation progresses.</p>
                    </div>
                </div>`;
            }
            
            let html = `<div class="space-y-4 text-sm text-slate-700">`;
            html += cashFlowTable; // Prepend Table
            
            if (baseline) {
                html += `<div class="p-3 bg-indigo-50 border border-indigo-100 rounded-lg">
                            At Year ${Number(this.inspectorYear) || 1}, <strong>${winner.name}</strong> results in a Net Worth of ${fmt(winner.nw)}.
                            Compared to <strong>${baseline.name}</strong> (${fmt(baseline.nw)}), you are better off by ${fmt(winner.nw - baseline.nw)}.
                         </div>`;
            } else {
                 html += `<div class="p-3 bg-indigo-50 border border-indigo-100 rounded-lg">
                            At Year ${Number(this.inspectorYear) || 1}, <strong>${winner.name}</strong> results in a Net Worth of ${fmt(winner.nw)}.
                         </div>`;
            }

            const wBreakdown = winner.s.breakdown;
            html += `<div><h4 class="font-bold text-slate-900 mb-1">Why ${winner.name} wins:</h4>
                     <ul class="list-disc list-inside space-y-1 ml-1">`;
            
            if (winner.type === 'Rent') {
                html += `<li>You avoided property ownership costs (Interest, Maintenance, Stamp Duty).</li>`;
                html += `<li>Your "Dead Money" costs were limited to Rent (${fmtK(wBreakdown.rent[idx])}).</li>`;
                html += `<li>The surplus cash invested in the stock market compounded significantly.</li>`;
            } else {
                html += `<li>Although you paid ${fmtK(wBreakdown.interest[idx])} in Mortgage Interest, you gained significant Equity.</li>`;
                html += `<li>Your property grew in value, acting as a "forced savings" account.</li>`;
                if (winner.s === r.stratC) {
                    html += `<li>You earned tax-efficient lodger income under Rent-a-Room Relief which offset housing costs.</li>`;
                } else if (winner.type === 'Inv' || winner.type === 'Mix') {
                    html += `<li>You earned BTL rental income which helped offset ownership costs.</li>`;
                }
            }
            html += `</ul></div>`;
            
            if (runnerUp && baseline && runnerUp.name !== baseline.name) {
                 const diff = winner.nw - runnerUp.nw;
                 html += `<div class="mt-3 pt-3 border-t border-gray-100">
                            <h4 class="font-bold text-slate-900 mb-1 text-xs uppercase tracking-wide text-gray-500">Versus Next Best Option</h4>
                            <p class="text-xs">
                                Note: This strategy also beat <strong>${runnerUp.name}</strong> by ${fmt(diff)}.
                                ${winner.name.includes('Lodger') ? 'The extra tax-free income from the lodger provided the edge over a standard purchase.' : ''}
                                ${winner.name.includes('BTL') ? 'The leverage from the additional property amplified gains.' : ''}
                            </p>
                          </div>`;
            }

            html += `</div>`;
            return html;
        },

        get headlineHTML() {
            if (!this.results) return '<h2>Calculating...</h2>';
            const dispYear = Number(this.inspectorYear) || 1;
            const idx = dispYear - 1;
            const r = this.results;
            const strats = [
                {name: 'Rent', val: this.getNW(r.stratA, idx), interest: 0, code: 'A', type: 'Rent', show: true},
                {name: 'Buy Home', val: r.possibleB ? this.getNW(r.stratB, idx) : -Infinity, interest: r.possibleB ? r.stratB.totalInterest[idx] : 0, code: 'B', type: 'Buy', show: this.i.home.active},
                {name: 'Buy Home + Lodger', val: r.possibleB ? this.getNW(r.stratC, idx) : -Infinity, interest: r.possibleB ? r.stratC.totalInterest[idx] : 0, code: 'C', type: 'Buy', show: this.i.home.active && this.i.home.lodger.active},
                {name: 'BTL (Ltd Co)', val: r.possibleD ? this.getNW(r.stratD, idx) : -Infinity, interest: r.possibleD ? r.stratD.totalInterest[idx] : 0, code: 'D', type: 'Buy', show: this.i.btl.active && this.i.btl.wrappers.company},
                {name: 'BTL (Personal)', val: r.possibleE ? this.getNW(r.stratE, idx) : -Infinity, interest: r.possibleE ? r.stratE.totalInterest[idx] : 0, code: 'E', type: 'Buy', show: this.i.btl.active && this.i.btl.wrappers.personal},
                {name: 'Home + BTL', val: r.possibleF ? this.getNW(r.stratF, idx) : -Infinity, interest: r.possibleF ? r.stratF.totalInterest[idx] : 0, code: 'F', type: 'Buy', show: this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company}
            ].filter(s => s.show); 
            
            if (strats.length === 0) return '';
            strats.sort((a,b) => b.val - a.val);
            const winner = strats[0];
            
            if (!strats.some(s => s.type === 'Buy' && s.val > -Infinity) && (this.i.home.active || this.i.btl.active)) return `<h2 class="text-2xl font-bold">Renting is the only option</h2><p class="opacity-90">Insufficient liquid assets for purchase.</p>`;
            
            const affordableStrats = strats.filter(s => s.val > -Infinity);
            const rentVal = this.getNW(r.stratA, idx);
            let title, desc, subtext, badge = '';
            const be = this.breakEven;
            if (this.i.home.active && r.possibleB) {
                if (be) {
                    badge = `<span class="inline-block bg-white/20 text-white text-xs font-bold px-2 py-1 rounded ml-2">Breaks even in Year ${be} ⚖️</span>`;
                } else {
                    badge = `<span class="inline-block bg-white/20 text-white text-xs font-bold px-2 py-1 rounded ml-2">Rent Wins Forever 📉</span>`;
                }
            }
            
            let realityCheck = '';

            if (winner.type === 'Rent') {
                const runnerUp = affordableStrats[1] || null;
                if (!runnerUp) {
                    title = `Rent & Invest Projection 🏖️`;
                    desc = `At Year ${dispYear}, projected net worth is <strong>${this.formatCurrencyK(winner.val)}</strong>.`;
                    subtext = `Enable Main Home or Buy-to-Let in the sidebar to compare against property strategies.`;
                } else {
                    const diff = winner.val - runnerUp.val;
                    title = `Renting is the Wealthier Choice 🏖️ ${badge}`;
                    desc = `At Year ${dispYear}, projected to be <strong>${this.formatCurrencyK(diff)} wealthier</strong> than ${runnerUp.name}.`;
                    subtext = `You avoided mortgage interest and buying costs. Investing the surplus returns more.`;
                }

                // Reality Check Logic
                const flows = this.getYear1CashFlows();
                const rentFlow = flows.find(f => f.type === 'Rent');
                if (rentFlow && rentFlow.save > 500) {
                    realityCheck = `<div class="mt-4 p-3 bg-orange-100 border-l-4 border-orange-500 text-orange-800 text-sm">
                        <strong>⚠️ Reality Check:</strong> This result assumes you rigidly invest your <strong>${this.formatCurrency(rentFlow.save)}</strong> monthly surplus. 
                        If you spend this cash instead, Buying is likely the better choice.
                    </div>`;
                }

            } else {
                const diff = winner.val - rentVal;
                const safePropGrowth = Number(this.i.personal.propertyGrowth) || 0;
                title = `${winner.name} Wins 🏡 ${badge}`;
                desc = `At Year ${dispYear}, projected to make you <strong>${this.formatCurrencyK(diff)} wealthier</strong> than Renting.`;
                subtext = `Although you paid interest, the property equity growth and leverage outweighed it. (Assumes ${safePropGrowth}% growth)`;
            }
            return `<div class="flex flex-col gap-2">
                        <div class="flex flex-col md:flex-row md:items-center gap-4">
                            <div class="flex-1">
                                <h2 class="text-2xl font-bold leading-tight">${title}</h2>
                                <p class="text-lg mt-1">${desc}</p>
                                <p class="text-sm mt-2 opacity-80 border-l-2 border-white/30 pl-3">${subtext}</p>
                                <a href="#transparency-report" class="inline-block mt-3 text-xs font-bold text-indigo-200 hover:text-white border-b border-indigo-300/30 hover:border-white transition-colors">🔍 See the math (Transparency Report)</a>
                            </div>
                        </div>
                        ${realityCheck}
                    </div>`;
        },

        get inspectorData() {
            if (!this.results) return [];
            const y = this.inspectorYear - 1;
            const r = this.results;
            const getShortfall = (strat) => (strat && Array.isArray(strat.shortfallHistory)) ? (strat.shortfallHistory[y] || 0) : 0;
            const getCoShortfall = (strat) => (strat && Array.isArray(strat.coShortfallHistory)) ? (strat.coShortfallHistory[y] || 0) : 0;
            const list = [
                {name: 'Rent', nw: this.getNW(r.stratA, y), liq: r.stratA.liquidHistory[y], int: r.stratA.totalInterest[y], shortfall: getShortfall(r.stratA), coShortfall: getCoShortfall(r.stratA), firstShortfallYear: r.stratA.firstShortfallYear || null, firstCoShortfallYear: r.stratA.firstCoShortfallYear || null, code: 'A', type: 'Rent', visible: true},
                {name: 'Buy Home', nw: this.getNW(r.stratB, y), liq: r.stratB.liquidHistory[y], int: r.stratB.totalInterest[y], shortfall: getShortfall(r.stratB), coShortfall: getCoShortfall(r.stratB), firstShortfallYear: r.stratB.firstShortfallYear || null, firstCoShortfallYear: r.stratB.firstCoShortfallYear || null, code: 'B', type: 'Buy', visible: r.possibleB && this.i.home.active},
                {name: 'Buy Home + Lodger', nw: this.getNW(r.stratC, y), liq: r.stratC.liquidHistory[y], int: r.stratC.totalInterest[y], shortfall: getShortfall(r.stratC), coShortfall: getCoShortfall(r.stratC), firstShortfallYear: r.stratC.firstShortfallYear || null, firstCoShortfallYear: r.stratC.firstCoShortfallYear || null, code: 'C', type: 'Buy', visible: r.possibleB && this.i.home.active && this.i.home.lodger.active},
                {name: 'BTL (Ltd Co)', nw: this.getNW(r.stratD, y), liq: r.stratD.liquidHistory[y], int: r.stratD.totalInterest[y], shortfall: getShortfall(r.stratD), coShortfall: getCoShortfall(r.stratD), firstShortfallYear: r.stratD.firstShortfallYear || null, firstCoShortfallYear: r.stratD.firstCoShortfallYear || null, code: 'D', type: 'Inv', visible: r.possibleD && this.i.btl.active && this.i.btl.wrappers.company},
                {name: 'BTL (Personal)', nw: this.getNW(r.stratE, y), liq: r.stratE.liquidHistory[y], int: r.stratE.totalInterest[y], shortfall: getShortfall(r.stratE), coShortfall: getCoShortfall(r.stratE), firstShortfallYear: r.stratE.firstShortfallYear || null, firstCoShortfallYear: r.stratE.firstCoShortfallYear || null, code: 'E', type: 'Inv', visible: r.possibleE && this.i.btl.active && this.i.btl.wrappers.personal},
                {name: 'Home + BTL', nw: this.getNW(r.stratF, y), liq: r.stratF.liquidHistory[y], int: r.stratF.totalInterest[y], shortfall: getShortfall(r.stratF), coShortfall: getCoShortfall(r.stratF), firstShortfallYear: r.stratF.firstShortfallYear || null, firstCoShortfallYear: r.stratF.firstCoShortfallYear || null, code: 'F', type: 'Mix', visible: r.possibleF && this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company}
            ].filter(s => s.visible).map(s => ({...s, eq: (s.nw + s.shortfall) - s.liq, accentColor: STRATEGY_COLORS[s.code]}));

            const max = Math.max(...list.map(s=>s.nw)), min = Math.min(...list.map(s=>s.nw));
            return list.map(s => {
                let highlightClass = (s.nw === max) ? "bg-green-50/70 ring-1 ring-green-400" : (s.nw === min && list.length>1) ? "bg-red-50/50 ring-1 ring-red-200" : "bg-gray-50 ring-1 ring-gray-200";
                let badge = (s.nw === max) ? 'BEST' : (s.nw === min && list.length>1) ? 'WORST' : '';
                let badgeClass = (s.nw === max) ? 'text-green-800 bg-green-200' : 'text-red-800 bg-red-200';
                
                let equityLabel = (s.type === 'Rent') ? '📉 Exit Tax' : '🏠 Equity';
                let equityVal = (s.type === 'Rent') ? Math.max(0, s.liq - (s.nw + s.shortfall)) : ((s.nw + s.shortfall) - s.liq);
                
                return { ...s, highlightClass, badge, badgeClass, equityLabel, equityVal };
            });
        },

        get tableData() {
            if (!this.results) return [];
            const r = this.results;
            const strategies = [
                {name: 'Rent', s: r.stratA, show: true},
                {name: 'Buy Home', s: r.stratB, show: r.possibleB && this.i.home.active},
                {name: 'Buy Home + Lodger', s: r.stratC, show: r.possibleB && this.i.home.active && this.i.home.lodger.active},
                {name: 'BTL (Ltd Co)', s: r.stratD, show: r.possibleD && this.i.btl.active && this.i.btl.wrappers.company},
                {name: 'BTL (Personal)', s: r.stratE, show: r.possibleE && this.i.btl.active && this.i.btl.wrappers.personal},
                {name: 'Home + BTL', s: r.stratF, show: r.possibleF && this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company}
            ].filter(i => i.show);

            const years = [2, 5, 10, 15, 25, 40];
            const yearStats = {};
            years.forEach(y => {
                const vals = strategies.map(str => this.getNW(str.s, y-1));
                yearStats[y] = { max: Math.max(...vals), min: Math.min(...vals), count: vals.length };
            });

            return strategies.map(str => {
                const cells = years.map(y => {
                    const val = this.getNW(str.s, y-1);
                    const stats = yearStats[y];
                    let style = "text-gray-600";
                    if (val === stats.max) style = "font-bold text-green-700 bg-green-50 rounded-lg";
                    else if (val === stats.min && stats.count > 1) style = "text-red-600 bg-red-50 rounded-lg";
                    return { val: this.formatCurrencyK(val), style };
                });
                return { name: str.name, cells };
            });
        },
        
        get insights() {
            const tips = [];
            if (!this.i.home.active) return tips;
            
            const grossYield = (this.i.personal.rent.current * 12 / this.i.home.price) * 100;
            if (grossYield < 3.5) tips.push({icon: '📉', title: 'Low Yield', text: `Rent is only ${grossYield.toFixed(1)}% of price. Renting is likely superior.`});
            else if (grossYield > 6) tips.push({icon: '📈', title: 'High Yield', text: `Rent is ${grossYield.toFixed(1)}% of price. Buying saves significant cost.`});
            
            if (this.i.personal.stockGrowth > 10) tips.push({icon: '🚀', title: 'Aggressive Stocks', text: '10%+ growth is historically optimistic.'});
            if (this.i.home.depositPct < 15) tips.push({icon: '⚖️', title: 'High Leverage', text: 'Low deposit amplifies both gains and negative equity risks.'});
            return tips;
        },

        calculate() {
            try {
                let res = Engine.simulateStrategies(this.payload);
                if (this.i.settings.inflationAdjusted) {
                    res = Engine.adjustForInflation(res, this.i.personal.rent.inflation);
                }
                this.results = res;
                this.updateCharts();
            } catch(e) { console.error("Calc Error", e); }
        },
        
        updateCharts() {
            if (this.chartTimer) clearTimeout(this.chartTimer);
            this.chartTimer = setTimeout(() => { this.renderCharts(); }, 16);
        },

        renderCharts() {
            if (!this.results) return;
            const r = this.results;
            const len = this.simYears;
            const labels = Array.from({length: len}, (_, i) => `Year ${i+1}`);
            
            const getData = (s) => (this.valuationMode === 'gross' ? s.netWorth : s.netWorthLiquid).slice(0, len);
            const mkDs = (lbl, s, color, hidden) => ({ label: lbl, data: getData(s), borderColor: color, borderWidth: 2, tension: 0.3, hidden });
            
            const nwDatasets = [
                mkDs('Rent', r.stratA, STRATEGY_COLORS.A, false)
            ];
            
            if (this.i.home.active) {
                nwDatasets.push(mkDs('Buy Home', r.stratB, STRATEGY_COLORS.B, !r.possibleB));
                if (this.i.home.lodger.active) nwDatasets.push(mkDs('Buy Home + Lodger', r.stratC, STRATEGY_COLORS.C, !r.possibleB));
            }
            if (this.i.btl.active) {
                if (this.i.btl.wrappers.company) nwDatasets.push(mkDs('BTL (Ltd Co)', r.stratD, STRATEGY_COLORS.D, !r.possibleD));
                if (this.i.btl.wrappers.personal) nwDatasets.push(mkDs('BTL (Personal)', r.stratE, STRATEGY_COLORS.E, !r.possibleE));
            }
            if (this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company) {
                nwDatasets.push(mkDs('Home + BTL', r.stratF, STRATEGY_COLORS.F, !r.possibleF));
            }

            if (this.snapshot) {
                const snapData = this.getSnapshotSeries(len);
                if (snapData) {
                    nwDatasets.push({
                        label: `Snapshot: ${this.snapshot.label} (${this.snapshot.strategyName})`,
                        data: snapData,
                        borderColor: '#1e293b',
                        borderWidth: 2,
                        borderDash: [6, 4],
                        pointRadius: 0,
                        tension: 0.3,
                        fill: false
                    });
                }
            }
            
            if (nwChart) {
                nwChart.data.labels = labels;
                nwChart.data.datasets = nwDatasets;
                if (nwChart.options.plugins.verticalLine) {
                    nwChart.options.plugins.verticalLine.year = this.inspectorYear;
                }
                nwChart.update('none');
            } else {
                const verticalLinePlugin = {
                    id: 'verticalLine',
                    afterDraw: (chart) => {
                        if (chart.config.options.plugins.verticalLine && chart.config.options.plugins.verticalLine.year) {
                            const ctx = chart.ctx;
                            if (!ctx) return;
                            
                            const year = chart.config.options.plugins.verticalLine.year;
                            const xAxis = chart.scales.x; const yAxis = chart.scales.y;
                            
                            if (!xAxis || !yAxis) return;

                            const xPixel = xAxis.getPixelForValue(year - 1);
                            if (xPixel >= xAxis.left && xPixel <= xAxis.right) {
                                ctx.save(); ctx.beginPath(); ctx.moveTo(xPixel, yAxis.top); ctx.lineTo(xPixel, yAxis.bottom);
                                ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(79, 70, 229, 0.4)'; ctx.setLineDash([5, 5]);
                                ctx.stroke(); ctx.restore();
                            }
                        }
                    }
                };
                
                nwChart = new Chart(document.getElementById('netWorthChart').getContext('2d'), {
                    type: 'line', data: { labels, datasets: nwDatasets },
                    plugins: [verticalLinePlugin],
                    options: { 
                        responsive: true, maintainAspectRatio: false, 
                        interaction: { mode: 'index', intersect: false }, 
                        scales: { y: { ticks: { callback: v => this.formatCurrencyK(v) } } },
                        plugins: { verticalLine: { year: this.inspectorYear } }
                    }
                });
            }

            const idx = len - 1;
            const strategies = [
                {l:'Rent', s:r.stratA, v:true},
                {l:'Buy Home', s:r.stratB, v:r.possibleB && this.i.home.active},
                {l:'Lodger', s:r.stratC, v:r.possibleB && this.i.home.active && this.i.home.lodger.active},
                {l:'BTL (Co)', s:r.stratD, v:r.possibleD && this.i.btl.active && this.i.btl.wrappers.company},
                {l:'BTL (Pers)', s:r.stratE, v:r.possibleE && this.i.btl.active && this.i.btl.wrappers.personal},
                {l:'Home+BTL', s:r.stratF, v:r.possibleF && this.i.home.active && this.i.btl.active && this.i.btl.wrappers.company}
            ].filter(x => x.v);

            const labelsDM = strategies.map(x => x.l);
            const datasetsDM = [
                { label: 'Rent', data: strategies.map(x => x.s.breakdown.rent[idx]), backgroundColor: '#94a3b8', stack: 'Stack 0' },
                { label: 'Interest', data: strategies.map(x => x.s.breakdown.interest[idx]), backgroundColor: '#ef4444', stack: 'Stack 0' },
                { label: 'Maintenance', data: strategies.map(x => x.s.breakdown.maintenance[idx]), backgroundColor: '#f59e0b', stack: 'Stack 0' },
                { label: 'Tax', data: strategies.map(x => x.s.breakdown.tax[idx]), backgroundColor: '#8b5cf6', stack: 'Stack 0' },
                { label: 'Fees (Stamp/Legal)', data: strategies.map(x => x.s.breakdown.fees[idx]), backgroundColor: '#64748b', stack: 'Stack 0' }
            ];

            if (dmChart) {
                dmChart.data.labels = labelsDM;
                dmChart.data.datasets = datasetsDM;
                dmChart.update('none');
            } else {
                dmChart = new Chart(document.getElementById('deadMoneyChart').getContext('2d'), {
                    type: 'bar', 
                    data: { 
                        labels: labelsDM, 
                        datasets: datasetsDM 
                    },
                    options: { 
                        responsive: true, 
                        maintainAspectRatio: false, 
                        scales: { 
                            x: { stacked: true }, 
                            y: { stacked: true, ticks: { callback: v => this.formatCurrencyK(v) } } 
                        },
                        interaction: { mode: 'index', intersect: false }
                    }
                });
            }
        },

        save() { safeStorageSet('rentVsBuyData_v3', JSON.stringify(this.i)); }
    };
}

// Alpine Init
document.addEventListener('alpine:init', () => {
    Alpine.data('calculator', calculatorLogic);

    Alpine.directive('money', (el, { expression }, { effect, evaluateLater, evaluate }) => {
        const getVal = evaluateLater(expression);
        
        // Update View when Model changes
        effect(() => {
            getVal(val => {
                if (document.activeElement !== el) {
                    el.value = (val === null || val === undefined) ? '' : Number(val).toLocaleString();
                }
            });
        });

        // Update Model when View changes
        el.addEventListener('input', (e) => {
            const raw = e.target.value.replace(/,/g, '');
            const num = raw === '' ? 0 : parseFloat(raw);
            if (Number.isFinite(num) && num >= 0) {
                 // Safe assignment for simple paths
                 evaluate(`${expression} = ${num}`);
            }
        });
        
        // Re-format on blur
        el.addEventListener('blur', () => {
            getVal(val => {
                el.value = (val === null || val === undefined) ? '' : Number(val).toLocaleString();
            });
        });
    });
});

// Export for Testing
if (typeof module !== 'undefined') module.exports = { calculatorLogic, encodeBase64Utf8, decodeBase64Utf8 };