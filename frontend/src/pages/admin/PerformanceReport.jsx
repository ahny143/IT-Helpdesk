import { Alert, Button, Card, Col, DatePicker, Empty, Form, Row, Select, Skeleton, Statistic, Table, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { listCategories } from "../../services/categoryService";
import { getPerformanceReport } from "../../services/reportService";
import { listUsers } from "../../services/userService";

const statuses = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED"];
const priorities = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const formatMinutes = (value) => value === null || value === undefined ? "N/A" : `${value} min`;

export default function PerformanceReport() {
    const [form] = Form.useForm();
    const [options, setOptions] = useState({ supports: [], categories: [] });
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [optionsLoading, setOptionsLoading] = useState(true);
    const [error, setError] = useState("");

    const load = useCallback(async (params = {}) => {
        setLoading(true);
        setError("");
        setData(null);
        try { setData((await getPerformanceReport(params)).data.data); }
        catch (requestError) { setError(requestError.response?.data?.message || "Unable to load performance report"); }
        finally { setLoading(false); }
    }, []);

    useEffect(() => {
        let active = true;
        Promise.all([listUsers(), listCategories()]).then(([usersResponse, categoriesResponse]) => {
            if (!active) return;
            const users = usersResponse.data.data.users || [];
            setOptions({ supports: users.filter((user) => user.role === "IT_SUPPORT"), categories: categoriesResponse.data.data.categories || [] });
        }).catch((requestError) => { if (active) setError(requestError.response?.data?.message || "Unable to load report filters"); }).finally(() => { if (active) setOptionsLoading(false); });
        load();
        return () => { active = false; };
    }, [load]);

    const apply = async (values) => {
        if (loading) return;
        const params = {};
        if (values.range?.[0] && values.range?.[1]) { params.from = values.range[0].startOf("day").toISOString(); params.to = values.range[1].endOf("day").toISOString(); }
        if (values.supportId) params.supportId = values.supportId;
        if (values.priority) params.priority = values.priority;
        if (values.categoryId) params.categoryId = values.categoryId;
        await load(params);
    };
    const reset = () => { form.resetFields(); load(); };
    if (loading && !data) return <Skeleton active paragraph={{ rows: 12 }} />;
    if (error && !data) return <Alert type="error" showIcon message={error} action={<Button onClick={() => load()}>Retry</Button>} />;
    if (!data) return <Empty description="No performance report data" />;

    const ticketStatusData = statuses.map((status) => ({ name: status, value: data.summary?.ticketsByStatus?.[status] || 0 }));
    const priorityData = priorities.map((priority) => ({ name: priority, value: data.summary?.ticketsByPriority?.[priority] || 0 }));
    const ratingData = [1, 2, 3, 4, 5].map((score) => ({ name: `${score} star`, value: data.ratings?.byScore?.[score] || 0 }));
    const supports = data.bySupport || [];
    const performanceColumns = [
        { title: "IT Support", dataIndex: "supportId", render: (value) => options.supports.find((user) => user._id === value)?.fullName || value || "-" },
        { title: "Unique assigned", dataIndex: "assignedTickets" },
        { title: "Assignment events", dataIndex: "assignmentCount" },
        { title: "Resolved cycles", dataIndex: "resolvedTickets" },
        { title: "Avg. resolution", dataIndex: "averageResolutionMinutes", render: formatMinutes },
        { title: "SLA compliance", dataIndex: "slaComplianceRate", render: (value) => value === null || value === undefined ? "N/A" : `${value}%` },
        { title: "Availability", dataIndex: "availability", render: (value) => <Tag color={value === "AVAILABLE" ? "green" : "orange"}>{value}</Tag> }
    ];
    const availabilityValues = [data.availability?.resolutionTime, data.availability?.slaCompliance].map((value) => typeof value === "string" ? value.toLowerCase() : value);
    const unavailable = availabilityValues.some((value) => value === false || value === "partial" || value === "unavailable" || value === "no_resolvable_cycles");
    return <>
        <Typography.Title level={2}>Performance Report</Typography.Title>
        {error && <Alert type="error" showIcon message={error} action={<Button onClick={() => load()}>Retry</Button>} style={{ marginBottom: 16 }} />}
        <Card><Form form={form} layout="vertical" onFinish={apply}><Row gutter={16}><Col xs={24} md={8}><Form.Item name="range" label="Date range"><DatePicker.RangePicker style={{ width: "100%" }} /></Form.Item></Col><Col xs={24} md={5}><Form.Item name="supportId" label="IT Support"><Select allowClear loading={optionsLoading} options={options.supports.map((user) => ({ label: user.fullName, value: user._id }))} /></Form.Item></Col><Col xs={24} md={4}><Form.Item name="priority" label="Priority"><Select allowClear options={priorities.map((value) => ({ label: value, value }))} /></Form.Item></Col><Col xs={24} md={5}><Form.Item name="categoryId" label="Category"><Select allowClear loading={optionsLoading} options={options.categories.map((category) => ({ label: category.name, value: category._id }))} /></Form.Item></Col><Col xs={24} md={2}><Form.Item label=" "><Button type="primary" htmlType="submit" loading={loading} block>Apply</Button></Form.Item></Col><Col xs={24} md={2}><Form.Item label=" "><Button onClick={reset} disabled={loading} block>Reset</Button></Form.Item></Col></Row></Form></Card>
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>{[["Total Tickets", data.summary?.totalTickets], ["Resolved cycles", data.summary?.totalResolvedCycles], ["Closed tickets", data.summary?.totalClosedTickets], ["Unique assigned", data.assignment?.uniqueTicketsAssigned], ["Assignment events", data.assignment?.totalAssignmentCount], ["Avg. resolution", formatMinutes(data.summary?.averageResolutionMinutes)], ["SLA compliance", data.summary?.slaComplianceRate === null || data.summary?.slaComplianceRate === undefined ? "N/A" : `${data.summary.slaComplianceRate}%`]].map(([title, value]) => <Col xs={24} sm={12} lg={6} key={title}><Card><Statistic title={title} value={value === null || value === undefined ? "N/A" : value} /></Card></Col>)}</Row>
        {unavailable && <Alert type="warning" showIcon message="Một số chỉ số chưa đủ dữ liệu để tính chính xác; các giá trị N/A được giữ nguyên theo Backend." style={{ marginTop: 16 }} />}
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}><Col xs={24} lg={12}><Card title="Tickets by status"><ResponsiveContainer width="100%" height={280}><BarChart data={ticketStatusData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value" fill="#1677ff" /></BarChart></ResponsiveContainer></Card></Col><Col xs={24} lg={12}><Card title="Tickets by priority"><ResponsiveContainer width="100%" height={280}><BarChart data={priorityData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value" fill="#52c41a" /></BarChart></ResponsiveContainer></Card></Col></Row>
        <Card title="IT Support performance" style={{ marginTop: 16 }}><Table rowKey="supportId" dataSource={supports} columns={performanceColumns} pagination={{ pageSize: 10 }} locale={{ emptyText: <Empty description="No performance data" /> }} scroll={{ x: 900 }} /></Card>
        <Card title="Rating overview" style={{ marginTop: 16 }}><Row gutter={16}><Col xs={24} md={8}><Statistic title="Average rating" value={data.ratings?.averageScore === null || data.ratings?.averageScore === undefined ? "N/A" : data.ratings.averageScore} suffix={data.ratings?.averageScore === null || data.ratings?.averageScore === undefined ? "" : "/ 5"} /></Col><Col xs={24} md={8}><Statistic title="Total ratings" value={data.ratings?.totalRatings === null || data.ratings?.totalRatings === undefined ? "N/A" : data.ratings.totalRatings} /></Col><Col xs={24} md={8}><Typography.Text>Rating attribution: system-wide only</Typography.Text></Col></Row><ResponsiveContainer width="100%" height={240}><BarChart data={ratingData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value" fill="#faad14" /></BarChart></ResponsiveContainer></Card>
    </>;
}
