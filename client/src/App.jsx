import { useEffect, useState } from "react";

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const initial = { status: "checking" };

async function getHealth(path) {
    try {
        const response = await fetch(apiUrl + path, { signal: AbortSignal.timeout(8000) });
        const data = await response.json();
        if (!response.ok) return { status: "disconnected", http: response.status };
        return { ...data, http: response.status };
    } catch {
        return { status: "unreachable" };
    }
}

function HealthCard({ title, path, data }) {
    const healthy = ["healthy", "connected"].includes(data.status);
    const label = healthy ? "Operational" : data.status === "checking" ? "Checking" :
        data.status === "disconnected" ? "Disconnected" : "Unreachable";
    return (
        <article className="health-card">
            <div className="card-top">
                <h2>{title}</h2>
                <span className={"status " + (healthy ? "good" : data.status === "checking" ? "pending" : "bad")}>
                    <span aria-hidden="true" className="dot" />{label}
                </span>
            </div>
            <code>GET /api{path}</code>
            <p>{data.http ? "HTTP " + data.http : "No HTTP response yet"}</p>
            {data.serverTime && <small>Database time: {new Date(data.serverTime).toLocaleString()}</small>}
            {data.status === "unreachable" && <small>Make sure the Express server is running on port 5000.</small>}
            {data.status === "disconnected" && <small>Check PostgreSQL and server/.env, then retry.</small>}
        </article>
    );
}

export default function App() {
    const [api, setApi] = useState(initial);
    const [db, setDb] = useState(initial);
    const [loading, setLoading] = useState(true);
    const [checkedAt, setCheckedAt] = useState(null);

    async function refresh() {
        setLoading(true);
        const [apiResult, dbResult] = await Promise.all([
            getHealth("/health"), getHealth("/health/db")
        ]);
        setApi(apiResult);
        setDb(dbResult);
        setCheckedAt(new Date());
        setLoading(false);
    }

    useEffect(() => { refresh(); }, []);

    return (
        <div className="shell">
            <header className="header">
                <a className="brand" href="/"> <span className="brand-mark" aria-hidden="true">↗</span> FlowGuard</a>
                <span className="env">Local development</span>
            </header>
            <main>
                <div className="page-top">
                    <div><h1>System setup</h1><p>Verify your React, Express and PostgreSQL connections.</p></div>
                    <button onClick={refresh} disabled={loading}>{loading ? "Checking…" : "Run health checks"}</button>
                </div>
                <section className="health-grid" aria-label="Service health" aria-live="polite">
                    <HealthCard title="Express API" path="/health" data={api} />
                    <HealthCard title="PostgreSQL" path="/health/db" data={db} />
                </section>
                <p className="timestamp">{checkedAt ? "Last checked: " + checkedAt.toLocaleTimeString() : "Connecting to your backend…"}</p>
                <section className="panel">
                    <h2>Request flow</h2>
                    <div className="flow">
                        <div><strong>React</strong><small>Browser</small></div><span aria-hidden="true">→</span>
                        <div><strong>Express</strong><small>REST API</small></div><span aria-hidden="true">→</span>
                        <div><strong>PostgreSQL</strong><small>SQL query</small></div>
                    </div>
                    <p>The database check sends a request to Express, runs <code>SELECT NOW()</code> using a connection pool, and shows the result here.</p>
                </section>
                <section className="panel">
                    <h2>Next step</h2>
                    <p>Build registration, login and workspace authorization before exposing monitor management.</p>
                </section>
            </main>
            <footer>FlowGuard · Day 1–2 foundation</footer>
        </div>
    );
}
