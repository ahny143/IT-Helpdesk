import api from "./api";

export const getAdminDashboard = () => api.get("/dashboard/admin");
