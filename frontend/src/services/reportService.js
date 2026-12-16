import api from "./api";

export const getPerformanceReport = (params) => api.get("/reports/performance", { params });
