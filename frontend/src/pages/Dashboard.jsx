import { Alert, Card, Col, Empty, Row, Skeleton, Statistic, Table, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Link } from "react-router-dom";
import useAuth from "../hooks/useAuth";
import { getEmployeeDashboard } from "../services/dashboardService";
import { getItSupportDashboard } from "../services/itSupportDashboardService";
import { getAdminDashboard } from "../services/adminDashboardService";
import { listTickets } from "../services/ticketService";

const statuses = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED"];
const statusColors = ["#1677ff", "#13c2c2", "#722ed1", "#faad14", "#52c41a", "#8c8c8c"];
const priorities = { LOW: "green", MEDIUM: "blue", HIGH: "orange", CRITICAL: "red" };
const slaStates = ["ON_TRACK", "NEAR_DEADLINE", "BREACHED", "PAUSED", "COMPLETED"];

function EmployeeDashboard({ user }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try { setData((await getEmployeeDashboard()).data.data); }
        catch (requestError) { setError(requestError.response?.data?.message || "Unable to load dashboard"); }
        finally { setLoading(false); }
    }, []);
    useEffect(() => { load(); }, [load]);
    if (loading && !data) return <Skeleton active paragraph={{ rows: 8 }} />;
    if (error && !data) return <Alert type="error" showIcon message={error} action={<button type="button" onClick={load}>Retry</button>} />;
    if (!data) return <Empty description="No dashboard data" />;
    const chartData = statuses.map((status) => ({ name: status, value: data.countsByStatus?.[status] || 0 }));
    const columns = [
        { title: "Ticket", render: (_, ticket) => <Link to={`/tickets/${ticket._id}`}>{ticket.ticketCode}</Link> },
        { title: "Title", dataIndex: "title" },
        { title: "Priority", dataIndex: "priority", render: (value) => <Tag color={priorities[value]}>{value}</Tag> },
        { title: "Status", dataIndex: "status" },
        { title: "Created", dataIndex: "createdAt", render: (value) => new Date(value).toLocaleString() },
        { title: "Assignee", dataIndex: "assigneeId", render: (value) => value?.fullName || "Unassigned" }
    ];
    return <>
        <Typography.Title level={2}>Welcome, {user?.fullName}</Typography.Title>
        {error && <Alert type="error" showIcon message={error} action={<button type="button" onClick={load}>Retry</button>} style={{ marginBottom: 16 }} />}
        <Row gutter={[16, 16]}>{statuses.map((status) => <Col xs={12} md={8} lg={4} key={status}><Card><Statistic title={status} value={data.countsByStatus?.[status] || 0} /></Card></Col>)}</Row>
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
            <Col xs={24} lg={12}><Card title="Tickets by status">{data.total ? <ResponsiveContainer width="100%" height={280}><PieChart><Pie data={chartData} dataKey="value" nameKey="name" outerRadius={95} label>{chartData.map((entry, index) => <Cell key={entry.name} fill={statusColors[index]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer> : <Empty description="No tickets" />}</Card></Col>
            <Col xs={24} lg={12}><Card title="SLA summary"><Row gutter={[12, 12]}>{slaStates.map((state) => <Col span={12} key={state}><Statistic title={state} value={data.slaSummary?.[state] || 0} /></Col>)}</Row></Card></Col>
        </Row>
        <Card title="Recent tickets" style={{ marginTop: 16 }}><Table rowKey="_id" dataSource={data.recentTickets} columns={columns} pagination={false} locale={{ emptyText: <Empty description="No tickets" /> }} scroll={{ x: 800 }} /></Card>
    </>;
}

function GenericDashboard({ user }) {
    const [data, setData] = useState({ total: 0, open: 0, resolved: 0 });
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const active = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING"];
            const [totalResponse, ...responses] = await Promise.all([listTickets({ page: 1, limit: 1 }), ...active.map((status) => listTickets({ page: 1, limit: 1, status })), listTickets({ page: 1, limit: 1, status: "RESOLVED" }), listTickets({ page: 1, limit: 1, status: "CLOSED" })]);
            setData({ total: totalResponse.data.data.total || 0, open: responses.slice(0, active.length).reduce((sum, item) => sum + (item.data.data.total || 0), 0), resolved: responses.slice(active.length).reduce((sum, item) => sum + (item.data.data.total || 0), 0) });
        } catch (requestError) {
            setError(requestError.response?.data?.message || "Unable to load dashboard");
        } finally { setLoading(false); }
    }, []);
    useEffect(() => { load(); }, [load]);
    if (loading) return <Skeleton active paragraph={{ rows: 4 }} />;
    return <><Typography.Title level={2}>Welcome, {user?.fullName}</Typography.Title>{error && <Alert type="error" showIcon message={error} action={<button type="button" onClick={load}>Retry</button>} />}<Row gutter={[16, 16]}><Col xs={24} md={8}><Card><Statistic title="Visible tickets" value={data.total} /></Card></Col><Col xs={24} md={8}><Card><Statistic title="In progress" value={data.open} /></Card></Col><Col xs={24} md={8}><Card><Statistic title="Resolved or closed" value={data.resolved} /></Card></Col></Row></>;
}

function ItSupportDashboard({ user }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try { setData((await getItSupportDashboard()).data.data); }
        catch (requestError) { setError(requestError.response?.data?.message || "Unable to load dashboard"); }
        finally { setLoading(false); }
    }, []);
    useEffect(() => { load(); }, [load]);
    if (loading && !data) return <Skeleton active paragraph={{ rows: 10 }} />;
    if (error && !data) return <Alert type="error" showIcon message={error} action={<button type="button" onClick={load}>Retry</button>} />;
    if (!data) return <Empty description="No dashboard data" />;
    const chartData = statuses.map((status) => ({ name: status, value: data.countsByStatus?.[status] || 0 }));
    const ticketColumns = [
        { title: "Ticket", render: (_, ticket) => <Link to={`/tickets/${ticket._id}`}>{ticket.ticketCode}</Link> },
        { title: "Title", dataIndex: "title" },
        { title: "Priority", dataIndex: "priority", render: (value) => <Tag color={priorities[value]}>{value}</Tag> },
        { title: "Status", dataIndex: "status" },
        { title: "Employee", dataIndex: "employeeId", render: (value) => value?.fullName || "-" },
        { title: "SLA", dataIndex: "slaStatus", render: (value) => <Tag>{value || "-"}</Tag> }
    ];
    const slaColumns = [
        { title: "Ticket", render: (_, ticket) => <Link to={`/tickets/${ticket.ticketId}`}>{ticket.ticketCode}</Link> },
        { title: "Title", dataIndex: "title" },
        { title: "Priority", dataIndex: "priority" },
        { title: "Remaining minutes", dataIndex: "remainingMinutes", render: (value) => value < 0 ? `${Math.abs(value)} overdue` : value },
        { title: "Status", dataIndex: "slaStatus" }
    ];
    return <>
        <Typography.Title level={2}>IT Support Dashboard</Typography.Title>
        {error && <Alert type="error" showIcon message={error} action={<button type="button" onClick={load}>Retry</button>} style={{ marginBottom: 16 }} />}
        <Row gutter={[16, 16]}>{statuses.map((status) => <Col xs={12} md={8} lg={4} key={status}><Card><Statistic title={status} value={data.countsByStatus?.[status] || 0} /></Card></Col>)}</Row>
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
            <Col xs={24} lg={12}><Card title="Assigned tickets by status">{data.total ? <ResponsiveContainer width="100%" height={280}><PieChart><Pie data={chartData} dataKey="value" nameKey="name" outerRadius={95} label>{chartData.map((entry, index) => <Cell key={entry.name} fill={statusColors[index]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer> : <Empty description="No assigned tickets" />}</Card></Col>
            <Col xs={24} lg={12}><Card title="Ticket progress"><Row gutter={[12, 12]}>{[["Newly assigned", data.progress?.newlyAssigned], ["In progress", data.progress?.inProgress], ["Waiting", data.progress?.waiting], ["Completed", data.progress?.completed]].map(([title, value]) => <Col span={12} key={title}><Statistic title={title} value={value || 0} /></Col>)}</Row></Card><Card title="SLA summary" style={{ marginTop: 16 }}><Row gutter={[12, 12]}>{slaStates.map((state) => <Col span={12} key={state}><Statistic title={state} value={data.slaSummary?.[state] || 0} /></Col>)}</Row></Card></Col>
        </Row>
        <Card title="Recent assigned tickets" style={{ marginTop: 16 }}><Table rowKey="_id" dataSource={data.recentTickets} columns={ticketColumns} pagination={false} locale={{ emptyText: <Empty description="No assigned tickets" /> }} scroll={{ x: 900 }} /></Card>
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}><Col xs={24} lg={12}><Card title="Near deadline"><Table rowKey="ticketId" dataSource={data.nearDeadline} columns={slaColumns} pagination={false} locale={{ emptyText: <Empty description="No near-deadline tickets" /> }} scroll={{ x: 650 }} /></Card></Col><Col xs={24} lg={12}><Card title="Breached"><Table rowKey="ticketId" dataSource={data.breached} columns={slaColumns} pagination={false} locale={{ emptyText: <Empty description="No breached tickets" /> }} scroll={{ x: 650 }} /></Card></Col></Row>
    </>;
}

function AdminDashboard() {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try { setData((await getAdminDashboard()).data.data); }
        catch (requestError) { setError(requestError.response?.data?.message || "Unable to load admin dashboard"); }
        finally { setLoading(false); }
    }, []);
    useEffect(() => { load(); }, [load]);
    if (loading && !data) return <Skeleton active paragraph={{ rows: 12 }} />;
    if (error && !data) return <Alert type="error" showIcon message={error} action={<button type="button" onClick={load}>Retry</button>} />;
    if (!data) return <Empty description="No dashboard data" />;
    const ticketChart = statuses.map((status) => ({ name: status, value: data.tickets?.countsByStatus?.[status] || 0 }));
    const slaChart = slaStates.map((state) => ({ name: state, value: data.sla?.[state] || 0 }));
    const ratingChart = [1, 2, 3, 4, 5].map((score) => ({ name: `${score} star`, value: data.ratings?.byScore?.[score] || 0 }));
    const attentionColumns = [
        { title: "Ticket", render: (_, ticket) => <Link to={`/tickets/${ticket.ticketId}`}>{ticket.ticketCode}</Link> },
        { title: "Title", dataIndex: "title" },
        { title: "Priority", dataIndex: "priority", render: (value) => <Tag color={priorities[value]}>{value}</Tag> },
        { title: "Status", dataIndex: "status" },
        { title: "Employee", dataIndex: "employee", render: (value) => value?.fullName || "-" },
        { title: "Assignee", dataIndex: "assignee", render: (value) => value?.fullName || "Unassigned" },
        { title: "SLA", dataIndex: "slaStatus" }
    ];
    return <>
        <Typography.Title level={2}>Admin Dashboard</Typography.Title>
        {error && <Alert type="error" showIcon message={error} action={<button type="button" onClick={load}>Retry</button>} style={{ marginBottom: 16 }} />}
        <Row gutter={[16, 16]}>{statuses.map((status) => <Col xs={12} md={8} lg={4} key={status}><Card><Statistic title={status === "OPEN" ? "Open Tickets" : status} value={data.tickets?.countsByStatus?.[status] || 0} /></Card></Col>)}</Row>
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
            <Col xs={24} lg={12}><Card title="Tickets by status">{data.tickets?.total ? <ResponsiveContainer width="100%" height={280}><PieChart><Pie data={ticketChart} dataKey="value" nameKey="name" outerRadius={95} label>{ticketChart.map((entry, index) => <Cell key={entry.name} fill={statusColors[index]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer> : <Empty description="No tickets" />}</Card></Col>
            <Col xs={24} lg={12}><Card title="SLA overview"><ResponsiveContainer width="100%" height={280}><BarChart data={slaChart}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value" fill="#1677ff" /></BarChart></ResponsiveContainer></Card></Col>
        </Row>
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
            <Col xs={24} lg={12}><Card title="Rating overview"><Row gutter={[12, 12]}><Col span={12}><Statistic title="Average rating" value={data.ratings?.averageScore || 0} suffix="/ 5" /></Col><Col span={12}><Statistic title="Total ratings" value={data.ratings?.totalRatings || 0} /></Col></Row><ResponsiveContainer width="100%" height={220}><BarChart data={ratingChart}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value" fill="#faad14" /></BarChart></ResponsiveContainer><Link to="/admin/ratings">Manage ratings</Link></Card></Col>
            <Col xs={24} lg={12}><Card title="Users overview"><Row gutter={[12, 12]}>{["EMPLOYEE", "IT_SUPPORT", "ADMIN"].map((roleName) => <Col span={8} key={roleName}><Statistic title={roleName} value={data.users?.byRole?.[roleName] || 0} /></Col>)}<Col span={12}><Statistic title="Active" value={data.users?.active || 0} /></Col><Col span={12}><Statistic title="Locked" value={data.users?.inactive || 0} /></Col></Row><Link to="/admin/users">Manage users</Link></Card></Col>
        </Row>
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}><Col xs={24} lg={12}><Card title="Near deadline"><Table rowKey="ticketId" dataSource={data.attentionTickets?.nearDeadline} columns={attentionColumns} pagination={false} locale={{ emptyText: <Empty description="No near-deadline tickets" /> }} scroll={{ x: 900 }} /></Card></Col><Col xs={24} lg={12}><Card title="Breached"><Table rowKey="ticketId" dataSource={data.attentionTickets?.breached} columns={attentionColumns} pagination={false} locale={{ emptyText: <Empty description="No breached tickets" /> }} scroll={{ x: 900 }} /></Card></Col></Row>
    </>;
}

export default function Dashboard() {
    const { user } = useAuth();
    if (user?.role === "ADMIN") return <AdminDashboard />;
    if (user?.role === "IT_SUPPORT") return <ItSupportDashboard user={user} />;
    if (user?.role !== "EMPLOYEE") return <GenericDashboard user={user} />;
    return <EmployeeDashboard user={user} />;
}
