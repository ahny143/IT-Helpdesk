require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const mongoose = require("mongoose");
const Ticket = require("../models/Ticket");
const TicketHistory = require("../models/TicketHistory");
const User = require("../models/User");
const Category = require("../models/Category");
const Rating = require("../models/Rating");
const SLAConfig = require("../models/SLAConfig");
const Holiday = require("../models/Holiday");
const reportService = require("../services/reportService");
const slaService = require("../services/slaService");

const TEST_DATABASE = "IT_Helpdesk_Test";
const REOPEN_TICKET_ID = "6b202cb3430d30e14a0f411b";
const NORMAL_TICKET_ID = "6b1bfc7d0dd3068157e496bc";
const VIETNAM_TIMEZONE = "Asia/Ho_Chi_Minh";
const REPORT_FROM = "2026-12-14T17:00:00.000Z";
const REPORT_TO = "2026-12-15T16:59:59.999Z";

const asId = (value) => value?._id?.toString?.() || value?.toString?.() || null;
const asDate = (value) => value ? new Date(value) : null;
const dateValue = (value) => {
    const date = asDate(value);
    return date && !Number.isNaN(date.getTime()) ? { utc: date.toISOString(), vietnam: date.toLocaleString("en-GB", { timeZone: VIETNAM_TIMEZONE, hour12: false }) } : null;
};
const jsonValue = (value) => value === undefined ? null : value;
const historySummary = (history) => ({
    id: asId(history._id),
    action: history.action,
    createdAt: dateValue(history.createdAt),
    userId: asId(history.userId),
    oldValue: jsonValue(history.oldValue),
    newValue: jsonValue(history.newValue),
    description: history.description
});

const reportQuery = { from: REPORT_FROM, to: REPORT_TO };

async function run() {
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    if (mongoose.connection.name !== TEST_DATABASE) throw new Error(`Refusing audit: connected database is not ${TEST_DATABASE}`);

    console.log(`DATABASE=${mongoose.connection.name}`);
    console.log(`REPORT_QUERY=${JSON.stringify(reportQuery)}`);
    console.log(`REPORT_QUERY_VIETNAM=2026-12-15 00:00:00 through 2026-12-15 23:59:59.999`);

    const [tickets, histories, users, ratings, categories, slaConfigs, holidays] = await Promise.all([
        Ticket.find({ _id: { $in: [REOPEN_TICKET_ID, NORMAL_TICKET_ID] } }).lean(),
        TicketHistory.find({ ticketId: { $in: [REOPEN_TICKET_ID, NORMAL_TICKET_ID] } }).sort({ createdAt: 1 }).lean(),
        User.find().select("role isActive").lean(),
        Rating.countDocuments(),
        Category.countDocuments(),
        SLAConfig.countDocuments(),
        Holiday.countDocuments()
    ]);
    const usersById = new Map(users.map((user) => [asId(user._id), user]));
    const historiesByTicket = new Map();
    for (const history of histories) {
        const key = asId(history.ticketId);
        if (!historiesByTicket.has(key)) historiesByTicket.set(key, []);
        historiesByTicket.get(key).push(history);
    }

    console.log(`COUNTS=${JSON.stringify({ tickets: tickets.length, ticketHistories: histories.length, ratings, categories, slaConfigs, holidays })}`);
    for (const ticket of tickets) {
        const ticketHistories = historiesByTicket.get(asId(ticket._id)) || [];
        const cycles = await reportService.buildCycles(ticket, ticketHistories, usersById);
        const resolvedHistories = ticketHistories.filter((history) => history.action === "CHANGE_STATUS" && history.newValue?.status === "RESOLVED");
        const assignments = ticketHistories.filter((history) => history.action === "ASSIGN_TICKET");
        console.log(`TICKET=${JSON.stringify({
            _id: asId(ticket._id), ticketCode: ticket.ticketCode, title: ticket.title, status: ticket.status, priority: ticket.priority,
            createdAt: dateValue(ticket.createdAt), updatedAt: dateValue(ticket.updatedAt), resolvedAt: dateValue(ticket.resolvedAt), closedAt: dateValue(ticket.closedAt),
            employeeId: asId(ticket.employeeId), assigneeId: asId(ticket.assigneeId), slaStartedAt: dateValue(ticket.slaStartedAt), slaDueAt: dateValue(ticket.slaDueAt),
            slaVersion: ticket.slaVersion ?? null, slaPausedAt: dateValue(ticket.slaPausedAt), slaRemainingMinutes: ticket.slaRemainingMinutes ?? null,
            assignedAt: assignments[0] ? dateValue(assignments[0].createdAt) : null, resolutionCycles: cycles.length
        })}`);
        console.log(`HISTORY ticketId=${asId(ticket._id)} ${JSON.stringify(ticketHistories.map(historySummary))}`);
        console.log(`RESOLVED_SNAPSHOTS ticketId=${asId(ticket._id)} ${JSON.stringify(resolvedHistories.map(historySummary))}`);
        for (let index = 0; index < cycles.length; index += 1) {
            const cycle = cycles[index];
            const resolved = resolvedHistories[index];
            const assignment = assignments.find((history) => history.createdAt <= resolved.createdAt && history.createdAt > (index ? resolvedHistories[index - 1].createdAt : new Date(0)) && asId(history.newValue?.assigneeId) === asId(resolved.userId));
            const resolutionMinutesRaw = cycle.startAt && cycle.resolvedAt ? await slaService.remainingAt(cycle.startAt, cycle.resolvedAt) : null;
            console.log(`CYCLE=${JSON.stringify({
                ticketId: asId(ticket._id), cycleNumber: cycle.cycleNumber, resolvedHistoryId: asId(resolved?._id),
                assignmentHistoryId: asId(assignment?._id), assignmentAt: dateValue(assignment?.createdAt), assignedTo: asId(assignment?.newValue?.assigneeId),
                resolvedAt: dateValue(cycle.resolvedAt), resolverId: asId(cycle.resolverId), resolverRole: cycle.resolverRole,
                slaDueAt: dateValue(cycle.slaDueAt), slaVersion: resolved?.newValue?.slaVersion ?? resolved?.oldValue?.slaVersion ?? null,
                resolutionMinutesRaw, resolutionMinutesReport: cycle.resolutionMinutes, slaCompliant: cycle.slaCompliant,
                availability: cycle.availability, unavailableReasons: cycle.unavailableReasons
            })}`);
        }
    }
    const report = await reportService.report(reportQuery);
    console.log(`REPORT=${JSON.stringify({ filters: report.filters, summary: report.summary, assignment: report.assignment, bySupport: report.bySupport, availability: report.availability })}`);
    console.log("READ_ONLY_DETAILED_AUDIT=passed");
}

run().catch((error) => {
    console.error(`AUDIT_FAILED=${error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});
