const Ticket = require("../models/Ticket");
const TicketHistory = require("../models/TicketHistory");
const User = require("../models/User");
const ratingService = require("./ratingService");
const slaService = require("./slaService");

const STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED"];
const SLA_STATES = ["ON_TRACK", "NEAR_DEADLINE", "BREACHED", "PAUSED", "COMPLETED"];

const getTicketSummary = async (filter) => {
    const [statusCounts, slaTickets, total] = await Promise.all([
        Ticket.aggregate([{ $match: filter }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
        Ticket.find({ ...filter, slaDueAt: { $exists: true, $ne: null } }).select("status pendingType slaDueAt slaPausedAt slaRemainingMinutes"),
        Ticket.countDocuments(filter)
    ]);
    const countsByStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]));
    for (const item of statusCounts) countsByStatus[item._id] = item.count;
    const slaSummary = Object.fromEntries(SLA_STATES.map((state) => [state, 0]));
    for (const ticket of slaTickets) {
        const remainingMinutes = await slaService.currentRemaining(ticket);
        slaSummary[slaService.getStatus(ticket, remainingMinutes)] += 1;
    }
    return { total, countsByStatus, slaSummary };
};

const getEmployeeDashboard = async (userId) => {
    const filter = { employeeId: userId };
    const [summary, recentTickets] = await Promise.all([
        getTicketSummary(filter),
        Ticket.find(filter).select("ticketCode title priority status createdAt assigneeId").populate("assigneeId", "fullName email").sort({ createdAt: -1 }).limit(5)
    ]);
    return { ...summary, recentTickets };
};

const getItSupportDashboard = async (userId) => {
    const filter = { assigneeId: userId };
    const [summary, recentTickets] = await Promise.all([
        getTicketSummary(filter),
        Ticket.aggregate([
            { $match: filter },
            { $lookup: { from: TicketHistory.collection.name, let: { ticketId: "$_id" }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ["$ticketId", "$$ticketId"] }, { $eq: ["$action", "ASSIGN_TICKET"] }] } } }, { $sort: { createdAt: -1 } }, { $limit: 1 }], as: "assignmentHistory" } },
            { $sort: { "assignmentHistory.createdAt": -1, createdAt: -1 } },
            { $limit: 5 },
            { $lookup: { from: "users", localField: "employeeId", foreignField: "_id", pipeline: [{ $project: { fullName: 1, email: 1 } }], as: "employeeId" } },
            { $lookup: { from: "users", localField: "assigneeId", foreignField: "_id", pipeline: [{ $project: { fullName: 1, email: 1 } }], as: "assigneeId" } },
            { $unwind: { path: "$employeeId", preserveNullAndEmptyArrays: true } },
            { $unwind: { path: "$assigneeId", preserveNullAndEmptyArrays: true } },
            { $project: { ticketCode: 1, title: 1, priority: 1, status: 1, createdAt: 1, employeeId: 1, assigneeId: 1, assignedAt: { $arrayElemAt: ["$assignmentHistory.createdAt", 0] }, slaDueAt: 1, slaPausedAt: 1, pendingType: 1, slaRemainingMinutes: 1 } }
        ])
    ]);
    const recentWithSla = await Promise.all(recentTickets.map(async (ticket) => {
        const remainingMinutes = await slaService.currentRemaining(ticket);
        return { ...ticket, slaStatus: slaService.getStatus(ticket, remainingMinutes), remainingMinutes };
    }));
    const progress = {
        newlyAssigned: summary.countsByStatus.ASSIGNED,
        inProgress: summary.countsByStatus.IN_PROGRESS,
        waiting: summary.countsByStatus.PENDING,
        completed: summary.countsByStatus.RESOLVED + summary.countsByStatus.CLOSED
    };
    const monitored = await Ticket.find({ ...filter, status: { $nin: ["RESOLVED", "CLOSED"] }, slaDueAt: { $exists: true, $ne: null } }).select("ticketCode title priority status pendingType slaDueAt slaPausedAt slaRemainingMinutes");
    const nearDeadline = [];
    const breached = [];
    for (const ticket of monitored) {
        const remainingMinutes = await slaService.currentRemaining(ticket);
        const slaStatus = slaService.getStatus(ticket, remainingMinutes);
        const item = { ticketId: ticket._id, ticketCode: ticket.ticketCode, title: ticket.title, priority: ticket.priority, status: ticket.status, slaStatus, remainingMinutes, slaDueAt: ticket.slaDueAt };
        if (slaStatus === "NEAR_DEADLINE") nearDeadline.push(item);
        if (slaStatus === "BREACHED") breached.push(item);
    }
    return { ...summary, progress, recentTickets: recentWithSla, nearDeadline, breached };
};

const getAdminDashboard = async () => {
    const [summary, ratings, userGroups, attentionTickets] = await Promise.all([
        getTicketSummary({}),
        ratingService.statistics(),
        User.aggregate([{ $group: { _id: { role: "$role", isActive: "$isActive" }, count: { $sum: 1 } } }]),
        Ticket.find({ slaDueAt: { $exists: true, $ne: null }, status: { $nin: ["RESOLVED", "CLOSED"] } })
            .select("ticketCode title priority status employeeId assigneeId pendingType slaDueAt slaPausedAt slaRemainingMinutes")
            .populate("employeeId", "fullName email")
            .populate("assigneeId", "fullName email")
    ]);
    const users = { total: 0, active: 0, inactive: 0, byRole: { EMPLOYEE: 0, IT_SUPPORT: 0, ADMIN: 0 } };
    for (const group of userGroups) {
        users.total += group.count;
        if (group._id.isActive) users.active += group.count;
        else users.inactive += group.count;
        if (users.byRole[group._id.role] !== undefined) users.byRole[group._id.role] += group.count;
    }
    const nearDeadline = [];
    const breached = [];
    const priorityRank = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    for (const ticket of attentionTickets) {
        const remainingMinutes = await slaService.currentRemaining(ticket);
        const slaStatus = slaService.getStatus(ticket, remainingMinutes);
        const item = { ticketId: ticket._id, ticketCode: ticket.ticketCode, title: ticket.title, priority: ticket.priority, status: ticket.status, slaStatus, remainingMinutes, slaDueAt: ticket.slaDueAt, employee: ticket.employeeId, assignee: ticket.assigneeId };
        if (slaStatus === "NEAR_DEADLINE") nearDeadline.push(item);
        if (slaStatus === "BREACHED") breached.push(item);
    }
    const sortAttention = (left, right) => (priorityRank[left.priority] - priorityRank[right.priority]) || ((left.remainingMinutes || 0) - (right.remainingMinutes || 0));
    nearDeadline.sort(sortAttention);
    breached.sort(sortAttention);
    return { tickets: summary, sla: summary.slaSummary, ratings, users, attentionTickets: { nearDeadline: nearDeadline.slice(0, 5), breached: breached.slice(0, 5) } };
};

module.exports = { getEmployeeDashboard, getItSupportDashboard, getAdminDashboard };
