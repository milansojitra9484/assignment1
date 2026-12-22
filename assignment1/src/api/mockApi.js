// Mock backend for the Retail POS Billing assignment.
// Do not modify this file. Reviewers replace it with the original copy when testing.
// It has no dependencies and keeps all data in memory.

export class ApiError extends Error {
    constructor(status, code, message) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.code = code;
    }
}

const DEFAULT_LATENCY = {
    searchItems: 250,
    findByBarcode: 200,
    getItemsByIds: 200,
    checkStock: 300,
    listHeldBills: 200,
    holdBill: 250,
    deleteHeldBill: 150,
    saveBill: 600,
};

const NAMED_ITEMS = [
    { id: "ITM-0001", name: "Assam Tea", barcode: "2000000000011", primaryUnit: "Box", secondaryUnit: "Pcs", conversion: 12, rate: 120, gstRate: 5, cessPerPrimary: 0, stock: 20 },
    { id: "ITM-0002", name: "Soft Drink", barcode: "2000000000028", primaryUnit: "Crate", secondaryUnit: "Bottle", conversion: 24, rate: 960, gstRate: 28, cessPerPrimary: 12, stock: 5 },
    { id: "ITM-0003", name: "Notebook A5", barcode: "2000000000035", primaryUnit: "Pcs", secondaryUnit: null, conversion: 1, rate: 45.5, gstRate: 12, cessPerPrimary: 0, stock: 100 },
    { id: "ITM-0004", name: "Basmati Rice", barcode: "2000000000042", primaryUnit: "Bag", secondaryUnit: "Kg", conversion: 25, rate: 1850, gstRate: 5, cessPerPrimary: 0, stock: 8 },
    { id: "ITM-0005", name: "LED Bulb 9W", barcode: "2000000000059", primaryUnit: "Pcs", secondaryUnit: null, conversion: 1, rate: 99, gstRate: 18, cessPerPrimary: 0, stock: 0 },
];

const GST_RATES = [0, 5, 12, 18, 28];
const TOTAL_ITEMS = 10000;

const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const toPaise = value => Math.round(Number(value) * 100);

const buildItems = () => {
    const items = NAMED_ITEMS.map(item => ({ ...item }));
    for (let i = items.length + 1; i <= TOTAL_ITEMS; i++) {
        const code = String(i).padStart(4, "0");
        const hasSecondary = i % 3 === 0;
        items.push({
            id: `ITM-${code}`,
            name: `Catalog Item ${code}`,
            barcode: `3${String(i).padStart(12, "0")}`,
            primaryUnit: hasSecondary ? "Box" : "Pcs",
            secondaryUnit: hasSecondary ? "Pcs" : null,
            conversion: hasSecondary ? 10 : 1,
            rate: 10 + (i % 500),
            gstRate: GST_RATES[i % GST_RATES.length],
            cessPerPrimary: 0,
            stock: i % 11 === 0 ? 0 : 50,
        });
    }
    return items;
};

const legacyHeldBill = () => ({
    id: "HOLD-LEGACY-1",
    customer: "Walk-in",
    createdAt: "2026-01-15T10:30:00.000Z",
    items: [
        { itemId: "ITM-0001", qty: 2, price: 120 },
        { itemId: "ITM-0003", qty: "3", price: "45.50" },
    ],
});

let state;

const reset = () => {
    state = {
        items: buildItems(),
        heldBills: [legacyHeldBill()],
        savedBills: [],
        idempotency: new Map(),
        latency: { ...DEFAULT_LATENCY },
        failures: {},
        calls: {},
        nextHold: 1,
        nextBill: 1,
    };
};
reset();

const findItem = itemId => state.items.find(item => item.id === itemId);

const request = async (endpoint, args, handler) => {
    state.calls[endpoint] = (state.calls[endpoint] || 0) + 1;
    const latency = state.latency[endpoint];
    const failure = state.failures[endpoint]?.shift();
    await wait(typeof latency === "function" ? latency(args) : latency);

    if (failure === "network") throw new ApiError(0, "NETWORK_ERROR", "Network request failed");
    if (typeof failure === "number") throw new ApiError(failure, "SERVER_ERROR", `Request failed with status ${failure}`);
    if (failure === "commit_then_timeout") {
        handler();
        throw new ApiError(0, "TIMEOUT", "Request timed out");
    }
    return clone(handler());
};

export const api = {
    searchItems: ({ query = "", offset = 0, limit = 50 } = {}) =>
        request("searchItems", { query, offset, limit }, () => {
            const needle = query.trim().toLowerCase();
            const matches = needle
                ? state.items.filter(item => item.name.toLowerCase().includes(needle) || item.barcode.includes(needle))
                : state.items;
            return { items: matches.slice(offset, offset + limit), total: matches.length };
        }),

    findByBarcode: barcode =>
        request("findByBarcode", { barcode }, () => {
            const item = state.items.find(row => row.barcode === String(barcode).trim());
            if (!item) throw new ApiError(404, "BARCODE_NOT_FOUND", `No item found for barcode ${barcode}`);
            return item;
        }),

    // Unknown ids are left out of the result.
    getItemsByIds: ids =>
        request("getItemsByIds", { ids }, () => ids.map(findItem).filter(Boolean)),

    // qtyInPrimary is the quantity converted to the item's primary unit.
    checkStock: (itemId, qtyInPrimary) =>
        request("checkStock", { itemId, qtyInPrimary }, () => {
            const item = findItem(itemId);
            if (!item) throw new ApiError(404, "ITEM_NOT_FOUND", "Item not found");
            return { itemId, requested: Number(qtyInPrimary), available: item.stock, ok: Number(qtyInPrimary) <= item.stock };
        }),

    listHeldBills: () => request("listHeldBills", {}, () => state.heldBills),

    // Pass id to update an existing held bill. data can be any JSON-serializable object.
    holdBill: ({ id = null, customer = "Walk-in", data }) =>
        request("holdBill", { id, customer, data }, () => {
            if (id) {
                const existing = state.heldBills.find(bill => bill.id === id);
                if (!existing) throw new ApiError(404, "HOLD_NOT_FOUND", "Held bill not found");
                const updated = { id, customer, schemaVersion: 2, createdAt: existing.createdAt, data: clone(data) };
                state.heldBills = state.heldBills.map(bill => (bill.id === id ? updated : bill));
                return updated;
            }
            const created = { id: `HOLD-${state.nextHold++}`, customer, schemaVersion: 2, createdAt: new Date().toISOString(), data: clone(data) };
            state.heldBills.push(created);
            return created;
        }),

    deleteHeldBill: id =>
        request("deleteHeldBill", { id }, () => {
            state.heldBills = state.heldBills.filter(bill => bill.id !== id);
            return { success: true };
        }),

    // payload: { idempotencyKey, lines: [{ itemId, qty, unit: "primary"|"secondary" }],
    //            payments: [{ mode: "cash"|"upi"|"card", amount }], grandTotal }
    saveBill: payload =>
        request("saveBill", payload, () => {
            const { idempotencyKey, lines, payments, grandTotal } = payload || {};
            if (!idempotencyKey) throw new ApiError(422, "VALIDATION", "idempotencyKey is required");
            if (state.idempotency.has(idempotencyKey)) {
                return { ...state.idempotency.get(idempotencyKey), replayed: true };
            }
            if (!Array.isArray(lines) || lines.length === 0) throw new ApiError(422, "VALIDATION", "At least one line is required");

            const paid = (payments || []).reduce((sum, row) => sum + toPaise(row.amount), 0);
            if (paid !== toPaise(grandTotal)) throw new ApiError(422, "PAYMENT_MISMATCH", "Payments must equal the grand total");

            const required = new Map();
            for (const line of lines) {
                const item = findItem(line.itemId);
                if (!item) throw new ApiError(422, "VALIDATION", `Unknown item ${line.itemId}`);
                const qty = Number(line.qty);
                if (!(qty > 0)) throw new ApiError(422, "VALIDATION", `Invalid quantity for ${item.name}`);
                const primaryQty = line.unit === "secondary" ? qty / item.conversion : qty;
                required.set(item.id, (required.get(item.id) || 0) + primaryQty);
            }
            for (const [itemId, qty] of required) {
                const item = findItem(itemId);
                if (qty > item.stock + 1e-9) throw new ApiError(409, "INSUFFICIENT_STOCK", `Insufficient stock for ${item.name}`);
            }
            for (const [itemId, qty] of required) findItem(itemId).stock -= qty;

            const bill = { billId: `BILL-${String(state.nextBill++).padStart(5, "0")}`, grandTotal, savedAt: new Date().toISOString() };
            state.savedBills.push({ ...bill, payload: clone(payload) });
            state.idempotency.set(idempotencyKey, bill);
            return bill;
        }),
};

// Test helpers. Use these in your tests and to simulate slow or failing requests.
export const mockControl = {
    reset,
    // ms can be a number or a function: args => ms
    setLatency: (endpoint, ms) => { state.latency[endpoint] = ms; },
    setAllLatency: ms => { Object.keys(state.latency).forEach(key => { state.latency[key] = ms; }); },
    // mode: "network", an HTTP status such as 500, or "commit_then_timeout" (saveBill only)
    failNext: (endpoint, mode) => { (state.failures[endpoint] ||= []).push(mode); },
    setStock: (itemId, stock) => { findItem(itemId).stock = stock; },
    getStock: itemId => findItem(itemId)?.stock,
    getSavedBills: () => clone(state.savedBills),
    getHeldBills: () => clone(state.heldBills),
    getCallCount: endpoint => state.calls[endpoint] || 0,
};
