const mongoose = require("mongoose");
const Ticket = require("../models/Ticket");
const TicketHistory = require("../models/TicketHistory");
const User = require("../models/User");
const Rating = require("../models/Rating");
const slaService = require("./slaService");
const fail = (message, status) => Object.assign(new Error(message), { status });

const STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED"];
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const idOf = (value) => value && value.toString();
const valueId = (value) => idOf(value?._id || value);
const isStatusEvent = (history, status) => history.action === "CHANGE_STATUS" && history.newValue?.status === status;
const inRange = (value, query) => (!query.from || new Date(value) >= new Date(query.from)) && (!query.to || new Date(value) <= new Date(query.to));
const buildTicketStatistics = (records, query = {}) => {
    const ticketsByStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]));
    const ticketsByPriority = Object.fromEntries(PRIORITIES.map((priority) => [priority, 0]));
    for (const record of records.filter((item) => inRange(item.ticket.createdAt, query))) {
        if (Object.hasOwn(ticketsByStatus, record.ticket.status)) ticketsByStatus[record.ticket.status] += 1;
        if (Object.hasOwn(ticketsByPriority, record.ticket.priority)) ticketsByPriority[record.ticket.priority] += 1;
    }
    return { totalTickets: records.filter((record) => inRange(record.ticket.createdAt, query)).length, ticketsByStatus, ticketsByPriority };
};

const getPauseIntervals = (histories, start, end) => {
    const intervals = [];
    const reasons = [];
    let pausedAt = null;
    for (const history of histories) {
        const at = new Date(history.createdAt);
        if (at > end) break;
        if (history.action === "PAUSE_SLA" && !pausedAt) pausedAt = at;
        if (history.action === "RESUME_SLA" && pausedAt) {
            if (pausedAt < start || at > end) reasons.push("INCOMPLETE_PAUSE_INTERVAL");
            else intervals.push([pausedAt, at]);
            pausedAt = null;
        }
    }
    if (pausedAt) reasons.push("INCOMPLETE_PAUSE_INTERVAL");
    return { intervals, reasons: [...new Set(reasons)] };
};

const calculateResolutionMinutes = async (histories, start, end) => {
    const total = await slaService.remainingAt(start, end);
    const pauses = getPauseIntervals(histories, start, end);
    if (pauses.reasons.length) return { minutes: null, reasons: pauses.reasons };
    const pausedMinutes = await Promise.all(pauses.intervals.map(([from, to]) => slaService.remainingAt(from, to)));
    return { minutes: Math.max(0, total - pausedMinutes.reduce((sum, minutes) => sum + minutes, 0)), reasons: [] };
};

const buildCycles = async (ticket, histories, usersById) => {
    const ordered = [...histories].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const resolves = ordered.filter((history) => isStatusEvent(history, "RESOLVED"));
    const cycles = [];
    for (let index = 0; index < resolves.length; index += 1) {
        const resolved = resolves[index];
        const previousResolvedAt = index ? resolves[index - 1].createdAt : new Date(0);
        const resolver = usersById.get(idOf(resolved.userId));
        const assignments = ordered.filter((history) => history.action === "ASSIGN_TICKET" && history.createdAt <= resolved.createdAt && history.createdAt > previousResolvedAt);
        const assignment = assignments.reverse().find((history) => valueId(history.newValue?.assigneeId) === idOf(resolved.userId));
        const isSupportResolver = resolver?.role === "IT_SUPPORT";
        const deadlineValue = resolved.newValue?.slaDueAt || resolved.oldValue?.slaDueAt;
        const deadline = deadlineValue && !Number.isNaN(new Date(deadlineValue).getTime()) ? new Date(deadlineValue) : null;
        const unavailableReasons = [];
        const cycle = { cycleNumber: index + 1, resolvedAt: resolved.createdAt, resolverId: isSupportResolver ? resolved.userId : null, resolverRole: resolver?.role || null, startAt: assignment?.createdAt || null, slaDueAt: deadline, resolutionMinutes: null, slaCompliant: null, availability: "AVAILABLE", unavailableReasons };
        if (!isSupportResolver) cycle.availability = "SYSTEM_RESOLUTION";
        if (!assignment) unavailableReasons.push("MISSING_ASSIGNMENT_HISTORY");
        if (!deadline) unavailableReasons.push("MISSING_SLA_DEADLINE");
        if (isSupportResolver && assignment) {
            const resolution = await calculateResolutionMinutes(ordered, assignment.createdAt, resolved.createdAt);
            cycle.resolutionMinutes = resolution.minutes;
            unavailableReasons.push(...resolution.reasons);
        }
        if (unavailableReasons.length && isSupportResolver) cycle.availability = unavailableReasons[0];
        if (isSupportResolver && deadline) cycle.slaCompliant = new Date(resolved.createdAt) <= deadline;
        cycles.push(cycle);
    }
    return cycles;
};

const selectUnavailableCycles = async (tickets, historiesByTicket, usersById, query = {}) => {
    const items = [];
    for (const ticket of tickets) {
        if (query.priority && ticket.priority !== query.priority) continue;
        if (query.categoryId && idOf(ticket.categoryId) !== query.categoryId) continue;
        const cycles = await buildCycles(ticket, historiesByTicket.get(idOf(ticket._id)) || [], usersById);
        for (const cycle of cycles) {
            if (!cycle.unavailableReasons.length || !inRange(cycle.resolvedAt, query)) continue;
            if (query.supportId && idOf(cycle.resolverId) !== query.supportId) continue;
            items.push({ ticketId: ticket._id, ticketCode: ticket.ticketCode, cycleNumber: cycle.cycleNumber, resolvedAt: cycle.resolvedAt, supportId: cycle.resolverId, unavailableReasons: cycle.unavailableReasons });
        }
    }
    return items.sort((a, b) => new Date(a.resolvedAt) - new Date(b.resolvedAt));
};

const report = async (query = {}) => {
    if (query.supportId && !(await User.exists({ _id: query.supportId, role: "IT_SUPPORT" }))) throw fail("IT Support user not found", 400);
    const filter = {};
    if (query.priority) filter.priority = query.priority;
    if (query.categoryId) filter.categoryId = new mongoose.Types.ObjectId(query.categoryId);
    const tickets = await Ticket.find(filter).select("ticketCode title employeeId assigneeId priority status categoryId createdAt slaDueAt slaPausedAt pendingType").lean();
    const ticketIds = tickets.map((ticket) => ticket._id);
    const histories = await TicketHistory.find({ ticketId: { $in: ticketIds } }).sort({ createdAt: 1 }).lean();
    const users = await User.find({ _id: { $in: [...new Set(histories.map((history) => idOf(history.userId)).filter(Boolean))] } }).select("role").lean();
    const usersById = new Map(users.map((user) => [idOf(user._id), user]));
    const historiesByTicket = new Map();
    for (const history of histories) { const key = idOf(history.ticketId); if (!historiesByTicket.has(key)) historiesByTicket.set(key, []); historiesByTicket.get(key).push(history); }
    const ticketRecords = [];
    const allCycles = [];
    for (const ticket of tickets) {
        const ticketHistories = historiesByTicket.get(idOf(ticket._id)) || [];
        const cycles = await buildCycles(ticket, ticketHistories, usersById);
        const supportAssignments = ticketHistories.filter((history) => history.action === "ASSIGN_TICKET" && inRange(history.createdAt, query) && usersById.get(idOf(history.newValue?.assigneeId))?.role === "IT_SUPPORT");
        const supportResolvers = cycles.filter((cycle) => cycle.resolverRole === "IT_SUPPORT");
        if (query.supportId && !supportAssignments.some((history) => valueId(history.newValue?.assigneeId) === query.supportId) && !supportResolvers.some((cycle) => idOf(cycle.resolverId) === query.supportId)) continue;
        const cyclesInRange = cycles.filter((cycle) => inRange(cycle.resolvedAt, query));
        ticketRecords.push({ ticket, histories: ticketHistories, assignments: supportAssignments, cycles: cyclesInRange, createdInRange: inRange(ticket.createdAt, query), closedInRange: ticketHistories.some((history) => isStatusEvent(history, "CLOSED") && inRange(history.createdAt, query)) });
        allCycles.push(...cyclesInRange.map((cycle) => ({ ...cycle, ticketId: ticket._id, ticketCode: ticket.ticketCode, priority: ticket.priority })));
    }
    const ticketStatistics = buildTicketStatistics(ticketRecords, query);
    const performance = new Map();
    for (const record of ticketRecords) for (const history of record.assignments) { const supportId = valueId(history.newValue?.assigneeId); if (!performance.has(supportId)) performance.set(supportId, { supportId: history.newValue.assigneeId, assignedTickets: new Set(), assignmentCount: 0, resolvedTickets: new Set(), resolutionMinutes: [], slaMet: 0, slaEvaluated: 0 }); const item = performance.get(supportId); item.assignedTickets.add(idOf(record.ticket._id)); item.assignmentCount += 1; }
    for (const cycle of allCycles.filter((item) => item.resolverRole === "IT_SUPPORT")) { const supportId = idOf(cycle.resolverId); if (!performance.has(supportId)) performance.set(supportId, { supportId: cycle.resolverId, assignedTickets: new Set(), assignmentCount: 0, resolvedTickets: new Set(), resolutionMinutes: [], slaMet: 0, slaEvaluated: 0 }); const item = performance.get(supportId); item.resolvedTickets.add(idOf(cycle.ticketId)); if (cycle.resolutionMinutes !== null) item.resolutionMinutes.push(cycle.resolutionMinutes); if (cycle.slaCompliant !== null) { item.slaEvaluated += 1; if (cycle.slaCompliant) item.slaMet += 1; } }
    const bySupport = [...performance.values()].map((item) => ({ supportId: item.supportId, assignedTickets: item.assignedTickets.size, assignmentCount: item.assignmentCount, resolvedTickets: item.resolvedTickets.size, averageResolutionMinutes: item.resolutionMinutes.length ? Number((item.resolutionMinutes.reduce((sum, value) => sum + value, 0) / item.resolutionMinutes.length).toFixed(2)) : null, slaComplianceRate: item.slaEvaluated ? Number((item.slaMet / item.slaEvaluated * 100).toFixed(2)) : null, availability: item.resolutionMinutes.length || item.slaEvaluated ? "AVAILABLE" : "NO_RESOLVABLE_CYCLES" }));
    const completedCycles = allCycles.filter((cycle) => cycle.resolverRole === "IT_SUPPORT");
    const slaEvaluated = completedCycles.filter((cycle) => cycle.slaCompliant !== null);
    const ratingFilter = {};
    if (query.from || query.to) { ratingFilter.createdAt = {}; if (query.from) ratingFilter.createdAt.$gte = new Date(query.from); if (query.to) ratingFilter.createdAt.$lte = new Date(query.to); }
    const [ratingSummary] = await Rating.aggregate([{ $match: ratingFilter }, { $group: { _id: null, totalRatings: { $sum: 1 }, averageScore: { $avg: "$score" } } }]);
    const ratingGroups = await Rating.aggregate([{ $match: ratingFilter }, { $group: { _id: "$score", count: { $sum: 1 } } }]);
    const ratings = { totalRatings: ratingSummary?.totalRatings || 0, averageScore: ratingSummary ? Number(ratingSummary.averageScore.toFixed(2)) : 0, byScore: Object.fromEntries([1, 2, 3, 4, 5].map((score) => [score, ratingGroups.find((item) => item._id === score)?.count || 0])) };
    return { filters: query, summary: { ...ticketStatistics, totalResolvedCycles: allCycles.length, totalClosedTickets: ticketRecords.filter((record) => record.closedInRange).length, supportResolvedCycles: completedCycles.length, averageResolutionMinutes: completedCycles.filter((cycle) => cycle.resolutionMinutes !== null).length ? Number((completedCycles.filter((cycle) => cycle.resolutionMinutes !== null).reduce((sum, cycle) => sum + cycle.resolutionMinutes, 0) / completedCycles.filter((cycle) => cycle.resolutionMinutes !== null).length).toFixed(2)) : null, slaComplianceRate: slaEvaluated.length ? Number((slaEvaluated.filter((cycle) => cycle.slaCompliant).length / slaEvaluated.length * 100).toFixed(2)) : null }, assignment: { uniqueTicketsAssigned: new Set(ticketRecords.flatMap((record) => record.assignments.map((history) => idOf(history.ticketId)))).size, totalAssignmentCount: ticketRecords.reduce((sum, record) => sum + record.assignments.length, 0) }, bySupport, ratings, availability: { resolutionTime: completedCycles.some((cycle) => cycle.resolutionMinutes !== null), slaCompliance: slaEvaluated.length > 0, ratingAttribution: "SYSTEM_ONLY" } };
};

const unavailableCycles = async (query = {}) => {
    const { page = 1, limit = 20, ...filters } = query;
    if (filters.supportId && !(await User.exists({ _id: filters.supportId, role: "IT_SUPPORT" }))) throw fail("IT Support user not found", 400);
    const ticketFilter = {};
    if (filters.priority) ticketFilter.priority = filters.priority;
    if (filters.categoryId) ticketFilter.categoryId = new mongoose.Types.ObjectId(filters.categoryId);
    const tickets = await Ticket.find(ticketFilter).select("ticketCode priority categoryId").lean();
    const histories = await TicketHistory.find({ ticketId: { $in: tickets.map((ticket) => ticket._id) } }).sort({ createdAt: 1 }).lean();
    const userIds = [...new Set(histories.map((history) => idOf(history.userId)).filter(Boolean))];
    const users = await User.find({ _id: { $in: userIds } }).select("role").lean();
    const usersById = new Map(users.map((user) => [idOf(user._id), user]));
    const historiesByTicket = new Map();
    for (const history of histories) { const key = idOf(history.ticketId); if (!historiesByTicket.has(key)) historiesByTicket.set(key, []); historiesByTicket.get(key).push(history); }
    const items = await selectUnavailableCycles(tickets, historiesByTicket, usersById, filters);
    const total = items.length;
    const offset = (page - 1) * limit;
    return { filters: query, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }, items: items.slice(offset, offset + limit) };
};

module.exports = { report, unavailableCycles, buildCycles, selectUnavailableCycles, buildTicketStatistics };
