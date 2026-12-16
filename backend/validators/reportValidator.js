const { z } = require("zod");
const { PRIORITIES } = require("../models/Ticket");

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ObjectId");
const date = z.string().refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date");
const performanceQuerySchema = z.object({
    from: date.optional(),
    to: date.optional(),
    supportId: objectId.optional(),
    priority: z.enum(PRIORITIES).optional(),
    categoryId: objectId.optional()
}).strict().refine((value) => !value.from || !value.to || new Date(value.from) <= new Date(value.to), { message: "from must not be later than to", path: ["from"] });

const performanceUnavailableQuerySchema = performanceQuerySchema.extend({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
});

module.exports = { performanceQuerySchema, performanceUnavailableQuerySchema };
