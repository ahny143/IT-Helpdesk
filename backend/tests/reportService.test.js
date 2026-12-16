const assert = require("node:assert/strict");
const fs = require("node:fs");
const { buildCycles, selectUnavailableCycles, buildTicketStatistics } = require("../services/reportService");
const { performanceUnavailableQuerySchema } = require("../validators/reportValidator");
const slaService = require("../services/slaService");
slaService.remainingAt = async (from, to) => Math.max(0, Math.floor((new Date(to) - new Date(from)) / 60000));

const supportId = "507f1f77bcf86cd799439011";
const adminId = "507f1f77bcf86cd799439012";
const ticket = { _id: "507f1f77bcf86cd799439013", ticketCode: "TEST-REPORT", slaDueAt: new Date("2026-01-10T10:00:00Z") };
const users = new Map([[supportId, { role: "IT_SUPPORT" }], [adminId, { role: "ADMIN" }]]);
const date = (minutes) => new Date(Date.UTC(2026, 0, 5, 8, minutes));
const assign = (at, id = supportId) => ({ createdAt: at, action: "ASSIGN_TICKET", userId: adminId, newValue: { assigneeId: id } });
const resolve = (at, id = supportId, due = ticket.slaDueAt) => ({ createdAt: at, action: "CHANGE_STATUS", userId: id, oldValue: { slaDueAt: due }, newValue: { status: "RESOLVED", slaDueAt: due, slaVersion: 1, priority: "MEDIUM" } });

async function cycle(histories, expected) {
    const [result] = await buildCycles(ticket, histories, users);
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(result[key], value, key);
    return result;
}

(async () => {
    const ticketServiceSource = fs.readFileSync(require.resolve("../services/ticketService"), "utf8");
    assert.match(ticketServiceSource, /historyValue = to === "RESOLVED"/);
    assert.match(ticketServiceSource, /slaDueAt: ticket\.slaDueAt/);
    assert.match(ticketServiceSource, /slaVersion: ticket\.slaVersion/);
    assert.match(ticketServiceSource, /priority: ticket\.priority/);
    await cycle([assign(date(0)), resolve(date(60))], { resolutionMinutes: 60, slaCompliant: true, availability: "AVAILABLE", unavailableReasons: [] });
    const two = await buildCycles(ticket, [assign(date(0)), resolve(date(60)), assign(date(70)), resolve(date(120), supportId, new Date("2026-01-10T11:00:00Z"))], users);
    assert.equal(two.length, 2); assert.notEqual(two[0].slaDueAt.getTime(), two[1].slaDueAt.getTime());
    const priority = await cycle([assign(date(0)), { createdAt: date(30), action: "RECALCULATE_SLA", newValue: { slaDueAt: new Date("2026-01-10T11:00:00Z"), slaVersion: 2 } }, resolve(date(60), supportId, new Date("2026-01-10T11:00:00Z"))], { slaCompliant: true });
    assert.equal(priority.slaDueAt.toISOString(), "2026-01-10T11:00:00.000Z");
    await cycle([assign(date(0)), { createdAt: date(10), action: "PAUSE_SLA" }, { createdAt: date(20), action: "RESUME_SLA" }, resolve(date(60))], { availability: "AVAILABLE", unavailableReasons: [] });
    await cycle([assign(date(0)), { createdAt: date(10), action: "PAUSE_SLA" }, resolve(date(60))], { resolutionMinutes: null, availability: "INCOMPLETE_PAUSE_INTERVAL", unavailableReasons: ["INCOMPLETE_PAUSE_INTERVAL"] });
    await cycle([assign(date(0)), { createdAt: date(10), action: "PAUSE_SLA" }, { createdAt: date(20), action: "RESUME_SLA" }, { createdAt: date(30), action: "PAUSE_SLA" }, { createdAt: date(40), action: "RESUME_SLA" }, resolve(date(60))], { availability: "AVAILABLE" });
    await cycle([{ createdAt: date(-10), action: "PAUSE_SLA" }, assign(date(0)), resolve(date(60))], { resolutionMinutes: null, availability: "INCOMPLETE_PAUSE_INTERVAL" });
    await cycle([assign(date(0)), { createdAt: date(10), action: "PAUSE_SLA" }, resolve(date(10))], { resolutionMinutes: null, availability: "INCOMPLETE_PAUSE_INTERVAL" });
    await cycle([resolve(date(60))], { resolutionMinutes: null, availability: "MISSING_ASSIGNMENT_HISTORY", unavailableReasons: ["MISSING_ASSIGNMENT_HISTORY"] });
    await cycle([assign(date(0)), resolve(date(60), supportId, null)], { slaCompliant: null, availability: "MISSING_SLA_DEADLINE", unavailableReasons: ["MISSING_SLA_DEADLINE"] });
    await cycle([resolve(date(60), adminId, null)], { resolutionMinutes: null, slaCompliant: null, availability: "SYSTEM_RESOLUTION" });
    const combined = await cycle([assign(date(0)), { createdAt: date(10), action: "PAUSE_SLA" }, resolve(date(60), supportId, null)], { resolutionMinutes: null, slaCompliant: null, unavailableReasons: ["MISSING_SLA_DEADLINE", "INCOMPLETE_PAUSE_INTERVAL"] });
    assert.equal(combined.unavailableReasons.length, 2);
    const ticketA = { ...ticket, _id: "507f1f77bcf86cd799439014", ticketCode: "A", priority: "HIGH", categoryId: "507f1f77bcf86cd799439021" };
    const ticketB = { ...ticket, _id: "507f1f77bcf86cd799439015", ticketCode: "B", priority: "LOW", categoryId: "507f1f77bcf86cd799439022" };
    const historyMap = new Map([[ticketA._id, [assign(date(0)), resolve(date(60), supportId, null)]], [ticketB._id, [resolve(date(70), supportId, null)]]]);
    const selected = await selectUnavailableCycles([ticketA, ticketB], historyMap, users, { from: date(30), to: date(80), priority: "HIGH", categoryId: ticketA.categoryId, supportId });
    assert.equal(selected.length, 1); assert.equal(selected[0].ticketCode, "A");
    const defaults = performanceUnavailableQuerySchema.parse({});
    assert.deepEqual(defaults, { page: 1, limit: 20 });
    assert.equal(performanceUnavailableQuerySchema.parse({ page: "2", limit: "100" }).limit, 100);
    assert.throws(() => performanceUnavailableQuerySchema.parse({ limit: "101" }));
    assert.throws(() => performanceUnavailableQuerySchema.parse({ page: "0" }));
    assert.throws(() => performanceUnavailableQuerySchema.parse({ from: "2026-01-10", to: "2026-01-01" }));
    const statisticsRecords = [
        { ticket: { createdAt: "2026-12-14T17:51:47.963Z", status: "RESOLVED", priority: "MEDIUM" } },
        { ticket: { createdAt: "2026-12-11T13:37:01.213Z", status: "CLOSED", priority: "HIGH" } }
    ];
    const day = buildTicketStatistics(statisticsRecords, { from: "2026-12-14T17:00:00.000Z", to: "2026-12-15T16:59:59.999Z" });
    assert.equal(day.totalTickets, 1);
    assert.equal(day.ticketsByStatus.RESOLVED, 1);
    assert.equal(day.ticketsByPriority.MEDIUM, 1);
    assert.equal(buildTicketStatistics(statisticsRecords).totalTickets, 2);
    assert.equal(buildTicketStatistics(statisticsRecords, { from: "2026-12-14T17:00:00.000Z" }).totalTickets, 1);
    assert.equal(buildTicketStatistics(statisticsRecords, { to: "2026-12-14T16:59:59.999Z" }).totalTickets, 1);
    console.log("reportService resolution-cycle tests: 13 passed; unavailable-cycle filter/validator tests passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
