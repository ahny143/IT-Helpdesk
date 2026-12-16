const reportService = require("../services/reportService");
const { performanceQuerySchema, performanceUnavailableQuerySchema } = require("../validators/reportValidator");

const performance = async (req, res, next) => {
    try { res.json({ success: true, data: await reportService.report(performanceQuerySchema.parse(req.query)) }); }
    catch (error) { next(error); }
};

const unavailableCycles = async (req, res, next) => {
    try { res.json({ success: true, data: await reportService.unavailableCycles(performanceUnavailableQuerySchema.parse(req.query)) }); }
    catch (error) { next(error); }
};

module.exports = { performance, unavailableCycles };
