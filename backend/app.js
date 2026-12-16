const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const ticketRoutes = require("./routes/ticketRoutes");
const attachmentRoutes = require("./routes/attachmentRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const slaRoutes = require("./routes/slaRoutes");
const ratingRoutes = require("./routes/ratingRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");
const reportRoutes = require("./routes/reportRoutes");

const app = express();

app.use(cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173",
    credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api", attachmentRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/sla", slaRoutes);
app.use("/api/ratings", ratingRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/reports", reportRoutes);

app.use((error, req, res, next) => {
    console.error(`${req.method} ${req.originalUrl}:`, error.message);
    if (error.name === "MulterError") return res.status(400).json({ success: false, message: `Upload rejected: ${error.message}` });
    if (error.name === "ZodError") return res.status(400).json({ success: false, message: "Validation failed", errors: error.issues });
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A record with the same unique value already exists" });
    return res.status(error.status || 500).json({ success: false, message: error.status ? error.message : "Internal server error" });
});

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "IT Helpdesk API is running"
    });
});

module.exports = app;
