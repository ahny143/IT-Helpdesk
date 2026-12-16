require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const mongoose = require("mongoose");
const Ticket = require("../models/Ticket");
const TicketHistory = require("../models/TicketHistory");
const Rating = require("../models/Rating");
const User = require("../models/User");
const Category = require("../models/Category");
const SLAConfig = require("../models/SLAConfig");
const Holiday = require("../models/Holiday");

const TEST_DATABASE = "IT_Helpdesk_Test";
const statuses = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED"];
const priorities = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const requiredTicketFields = ["employeeId", "assigneeId", "status", "priority", "createdAt", "resolvedAt", "closedAt", "slaStartedAt", "slaDueAt", "slaPausedAt", "slaRemainingMinutes", "slaVersion"];

const countBy = (items, key) => Object.fromEntries(items.map((item) => [item._id || "UNKNOWN", item.count]));
const countHistoryTickets = async (action, minimum = 1) => {
    const rows = await TicketHistory.aggregate([
        { $match: { action } },
        { $group: { _id: "$ticketId", count: { $sum: 1 } } },
        { $match: { count: { $gt: minimum } } },
        { $count: "tickets" }
    ]);
    return rows[0]?.tickets || 0;
};
const countTicketsWithHistory = async (action) => {
    const rows = await TicketHistory.aggregate([{ $match: { action } }, { $group: { _id: "$ticketId" } }, { $count: "tickets" }]);
    return rows[0]?.tickets || 0;
};
const countMissing = async (field) => Ticket.countDocuments({ $or: [{ [field]: { $exists: false } }, { [field]: null }] });

async function run() {
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    if (mongoose.connection.name !== TEST_DATABASE) {
        throw new Error(`Refusing audit: connected database is not ${TEST_DATABASE}`);
    }
    console.log(`DATABASE=${TEST_DATABASE}`);

    const [tickets, histories, ratings, users, categories, slaConfigs, holidays] = await Promise.all([
        Ticket.countDocuments(), TicketHistory.countDocuments(), Rating.countDocuments(), User.countDocuments(), Category.countDocuments(), SLAConfig.countDocuments(), Holiday.countDocuments()
    ]);
    console.log(`COUNTS tickets=${tickets} ticketHistories=${histories} ratings=${ratings} users=${users} categories=${categories} slaConfigs=${slaConfigs} holidays=${holidays}`);

    const [statusRows, priorityRows, userRoleRows, activeUserRows, actionRows] = await Promise.all([
        Ticket.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
        Ticket.aggregate([{ $group: { _id: "$priority", count: { $sum: 1 } } }]),
        User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]),
        User.aggregate([{ $group: { _id: "$isActive", count: { $sum: 1 } } }]),
        TicketHistory.aggregate([{ $group: { _id: "$action", count: { $sum: 1 } } }])
    ]);
    const statusCounts = Object.fromEntries(statuses.map((status) => [status, 0]));
    for (const item of statusRows) statusCounts[item._id] = item.count;
    const priorityCounts = Object.fromEntries(priorities.map((priority) => [priority, 0]));
    for (const item of priorityRows) priorityCounts[item._id] = item.count;
    console.log(`STATUS_COUNTS=${JSON.stringify(statusCounts)}`);
    console.log(`PRIORITY_COUNTS=${JSON.stringify(priorityCounts)}`);
    console.log(`USER_ROLE_COUNTS=${JSON.stringify(countBy(userRoleRows, "_id"))}`);
    console.log(`USER_ACTIVE_COUNTS=${JSON.stringify(countBy(activeUserRows, "_id"))}`);
    console.log(`HISTORY_ACTION_COUNTS=${JSON.stringify(countBy(actionRows, "_id"))}`);

    const [multiAssigned, multiResolved, pauseTickets, resumeTickets, ratedTickets, missingFields] = await Promise.all([
        countHistoryTickets("ASSIGN_TICKET"),
        countHistoryTickets("CHANGE_STATUS"),
        countTicketsWithHistory("PAUSE_SLA"),
        countTicketsWithHistory("RESUME_SLA"),
        Rating.aggregate([{ $group: { _id: "$ticketId" } }, { $count: "tickets" }]).then((rows) => rows[0]?.tickets || 0),
        Promise.all(requiredTicketFields.map(async (field) => [field, await countMissing(field)]))
    ]);
    const resolvedHistoryRows = await TicketHistory.aggregate([{ $match: { action: "CHANGE_STATUS", "newValue.status": "RESOLVED" } }, { $group: { _id: "$ticketId", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $count: "tickets" }]);
    const pauseResumeRows = await TicketHistory.aggregate([{ $match: { action: { $in: ["PAUSE_SLA", "RESUME_SLA"] } } }, { $group: { _id: "$ticketId", actions: { $addToSet: "$action" } } }, { $match: { actions: { $all: ["PAUSE_SLA", "RESUME_SLA"] } } }, { $count: "tickets" }]);
    console.log(`MULTI_ASSIGNMENT_TICKETS=${multiAssigned}`);
    console.log(`MULTI_RESOLVED_TICKETS=${resolvedHistoryRows[0]?.tickets || 0}`);
    console.log(`TICKETS_WITH_PAUSE=${pauseTickets}`);
    console.log(`TICKETS_WITH_RESUME=${resumeTickets}`);
    console.log(`TICKETS_WITH_PAUSE_AND_RESUME=${pauseResumeRows[0]?.tickets || 0}`);
    console.log(`TICKETS_WITH_RATING=${ratedTickets}`);
    console.log(`MISSING_TICKET_FIELDS=${JSON.stringify(Object.fromEntries(missingFields))}`);
    console.log("READ_ONLY_AUDIT=passed");
}

run().catch((error) => {
    console.error(`AUDIT_FAILED=${error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});
