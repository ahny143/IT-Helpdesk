const router = require("express").Router();
const auth = require("../middlewares/authMiddleware");
const role = require("../middlewares/roleMiddleware");
const controller = require("../controllers/reportController");

router.use(auth);
router.get("/performance", role("ADMIN"), controller.performance);
router.get("/performance/unavailable-cycles", role("ADMIN"), controller.unavailableCycles);

module.exports = router;
