import { useEffect, useState } from "react";
import { Activity, Database, ShieldCheck, ShoppingBag } from "lucide-react";
import { adminFetch } from "./adminApi";

const card = "rounded-2xl border border-gray-100 bg-white p-5 shadow-sm";
const time = ms => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const ping = service => service.status === "ok" ? `${service.pingMs} ms` : service.status;
function uptime(seconds) {
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m ${seconds % 60}s`;
}

function Panel({ title, icon, rows }) {
  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 font-bold">{icon}{title}</h2>
      <dl className="mt-3 divide-y divide-gray-100 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2 py-3">
            <dt className="text-gray-500">{label}</dt>
            <dd className={`font-semibold tabular-nums ${value === "unavailable" ? "text-red-600" : ""}`}>{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Traffic({ data }) {
  const peak = Math.max(...data.map(d => d.requests));
  const line = data.map(({ requests }, i) => `${i * 900 / 59},${180 - requests * 180 / Math.max(1, peak)}`).join(" ");
  return (
    <section className={card}>
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold"><Activity size={18} />Requests per minute</h2>
        <span className="text-sm text-gray-500">Peak {peak} / min</span>
      </div>
      <svg viewBox="0 0 900 180" preserveAspectRatio="none" className="my-5 h-44 w-full overflow-visible"
        role="img" aria-label={`Traffic over 60 minutes, ${data.reduce((n, d) => n + d.requests, 0)} requests`}>
        <defs>
          <linearGradient id="trafficFill" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#0d9488" stopOpacity=".22" />
            <stop offset="1" stopColor="#0d9488" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[0, 45, 90, 135, 180].map(y => <path key={y} d={`M0 ${y}H900`} stroke="#e5e7eb" strokeDasharray="4 4" />)}
        <polygon points={`0,180 ${line} 900,180`} fill="url(#trafficFill)" />
        <polyline points={line} stroke="#0f766e" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" fill="none" />
        {data.map((d, i) => (
          <rect key={d.minute} x={i * 900 / 59 - 7.5} width="15" height="180" fill="transparent" className="hover:fill-teal-700/10">
            <title>{time(d.minute)} · {d.requests} requests</title>
          </rect>
        ))}
      </svg>
      <div className="flex justify-between text-xs text-gray-500">
        {[0, 15, 30, 45, 59].map(i => <span key={i}>{time(data[i].minute)}</span>)}
      </div>
    </section>
  );
}

export default function AdminSystem() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    async function refresh() {
      if (busy) return;
      busy = true;
      try {
        const result = await adminFetch("/api/admin/system", { signal: controller.signal });
        if (!controller.signal.aborted) { setData(result); setError(""); }
      } catch {
        if (!controller.signal.aborted) setError("Could not refresh system health. Retrying in 15 seconds.");
      } finally { busy = false; }
    }
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => { clearInterval(timer); controller.abort(); };
  }, []);

  if (!data) return <p role="status">{error || "Loading system health…"}</p>;
  const { services, today, cacheHitRatio } = data;
  const stats = [
    ["Requests this minute", data.requestsPerMinute],
    ["p95 response time", `${data.p95Ms} ms`],
    ["Cache hit ratio", cacheHitRatio == null ? "—" : `${(cacheHitRatio * 100).toFixed(1)}%`],
    ["5xx errors", data.errors5xx],
  ];
  return (
    <div className="space-y-5 text-[#111111]">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">System Health</h1>
        <p className="mt-2 text-sm text-gray-500">This API instance · Last 60 minutes · Updated {time(data.sampledAt)} · Refreshes every 15s</p>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className={card}>
            <p className="text-sm text-gray-500">{label}</p>
            <p className="mt-2 text-2xl font-extrabold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <Traffic data={data.traffic} />
      <p className="break-all text-sm text-gray-500">Top route <code className="text-gray-900">{data.topRoute ?? "—"}</code></p>
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Services" icon={<Database size={18} />} rows={[
          ["API uptime", uptime(services.uptimeSeconds)], ["PostgreSQL", ping(services.postgres)], ["Redis", ping(services.redis)],
        ]} />
        <Panel title="Security" icon={<ShieldCheck size={18} />} rows={[
          ["Failed logins", data.failedLogins], ["Rate limit blocks", data.rateLimitBlocks],
        ]} />
        <Panel title="Orders today · IST" icon={<ShoppingBag size={18} />} rows={[
          ["Online", today?.online], ["Cash on delivery", today?.cod],
        ]} />
      </div>
    </div>
  );
}
