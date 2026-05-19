import { useState, useEffect } from "react";
import Papa from "papaparse";

const LEAVE_TYPES = {
  annual:    { label: "Annual Leave",    color: "#6264A7", days: 12, emoji: "🌴" },
  unpaid:  { label: "Unpaid Leave",  color: "#0078D4", days: 0,  emoji: "🏠" },
  sick:      { label: "Sick Leave",      color: "#D83B01", days: 10, emoji: "🤒" },
};

export default function App() {
  const [tab, setTab] = useState("apply");
  const [employees, setEmployees] = useState([]);
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [form, setForm] = useState({ empId: "", type: "annual", start: "", end: "", reason: "" });
  const [filterEmp, setFilterEmp] = useState("");
  const [filterMonth, setFilterMonth] = useState(new Date().toISOString().slice(0, 7));
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletePassword, setDeletePassword] = useState("");
  const [approvalTarget, setApprovalTarget] = useState(null);
  const [approvalPassword, setApprovalPassword] = useState("");

  useEffect(() => {
    async function init() {
      try {
        const raw = await window.fs.readFile("employee.csv", { encoding: "utf8" });
        const { data } = Papa.parse(raw, { header: true, skipEmptyLines: true });
        setEmployees(data.map((r, i) => ({
          id: `e${i}`,
          name: r.DisplayName || "",
          email: r.PrimarySmtpAddress || "",
          title: r.Title || "",
        })));
      } catch {}
      try {
        const response = await fetch("/api/applications");
        if (response.ok) setApps(await response.json());
      } catch {}
      setLoading(false);
    }
    init();
  }, []);

  const showToast = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3000);
  };

  const persist = async (next) => {
    setApps(next);
    try {
      const response = await fetch("/api/applications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error("Save failed");
      setApps(await response.json());
    } catch {
      showToast("Could not save changes to SQLite.", false);
    }
  };

  const workDays = (s, e) => {
    if (!s || !e) return 0;
    let n = 0;
    for (let d = new Date(s); d <= new Date(e); d.setDate(d.getDate() + 1)) {
      const w = d.getDay();
      if (w !== 0 && w !== 6) n++;
    }
    return n;
  };

  const balance = (empId, type) => {
    const used = apps
      .filter(a => a.empId === empId && a.type === type && a.status === "approved")
      .reduce((s, a) => s + a.days, 0);
    return LEAVE_TYPES[type].days - used;
  };

  const handleSubmit = () => {
    if (!form.empId || !form.start || !form.end) { showToast("Please fill all required fields.", false); return; }
    if (form.end < form.start) { showToast("End date must be after start date.", false); return; }
    const days = workDays(form.start, form.end);
    if (days === 0) { showToast("No working days in selected range.", false); return; }
    const bal = balance(form.empId, form.type);
    if (days > bal) { showToast(`Insufficient balance. Available: ${bal} days.`, false); return; }
    persist([...apps, {
      id: `a${Date.now()}`,
      ...form,
      days,
      status: "pending",
      submittedAt: new Date().toISOString(),
    }]);
    setForm({ empId: "", type: "annual", start: "", end: "", reason: "" });
    showToast("Leave application submitted successfully!");
  };

  const setStatus = async () => {
    if (!approvalTarget || !approvalPassword) return;
    try {
      const response = await fetch(`/api/applications/${encodeURIComponent(approvalTarget.id)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: approvalTarget.status, password: approvalPassword }),
      });
      const next = await response.json();
      if (!response.ok) throw new Error(next.error || "Approval failed");
      setApps(next);
      setApprovalTarget(null);
      setApprovalPassword("");
      showToast(approvalTarget.status === "approved" ? "Application approved" : "Application rejected", approvalTarget.status === "approved");
    } catch (error) {
      showToast(error.message || "Could not update application.", false);
    }
  };

  const deleteRecord = async () => {
    if (!deleteTarget || !deletePassword) return;
    try {
      const response = await fetch(`/api/applications/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: deletePassword }),
      });
      const next = await response.json();
      if (!response.ok) throw new Error(next.error || "Delete failed");
      setApps(next);
      setDeleteTarget(null);
      setDeletePassword("");
      showToast("Record deleted.");
    } catch (error) {
      showToast(error.message || "Could not delete record.", false);
    }
  };

  const pending = apps.filter(a => a.status === "pending");
  const filteredRecords = apps.filter(a => !filterEmp || a.empId === filterEmp);

  const summaryData = employees.map(emp => {
    const row = { ...emp, taken: {}, bal: {} };
    Object.keys(LEAVE_TYPES).forEach(t => {
      row.taken[t] = apps.filter(a =>
        a.empId === emp.id && a.type === t && a.status === "approved" &&
        a.start.slice(0, 7) === filterMonth
      ).reduce((s, a) => s + a.days, 0);
      row.bal[t] = balance(emp.id, t);
    });
    return row;
  });

  const emp = (id) => employees.find(e => e.id === id);

  if (loading) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center", height:"100vh", fontFamily:"Segoe UI", color:"#6264A7", fontSize:16 }}>
      Loading employees...
    </div>
  );

  const TABS = [
    { id:"apply",     label:"Apply",     icon:"📋" },
    { id:"approvals", label:`Approvals${pending.length ? ` (${pending.length})` : ""}`, icon:"✅" },
    { id:"records",   label:"Records",   icon:"📁" },
    { id:"summary",   label:"Summary",   icon:"📊" },
  ];

  return (
    <div style={{ fontFamily:"Segoe UI,sans-serif", minHeight:"100vh", background:"#f3f2f1" }}>
      {/* Header */}
      <div style={{ background:"linear-gradient(135deg,#6264A7,#464775)", color:"#fff", padding:"18px 28px", display:"flex", alignItems:"center", gap:12 }}>
        <span style={{ fontSize:28 }}>🗓️</span>
        <div>
          <div style={{ fontSize:20, fontWeight:700, letterSpacing:0.3 }}>Team Leave Manager</div>
          <div style={{ fontSize:12, opacity:0.75 }}>{employees.length} employees · Apply · Approve · Track</div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ background:"#fff", display:"flex", borderBottom:"2px solid #edebe9", paddingLeft:12 }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            padding:"12px 18px", border:"none", background:"none", cursor:"pointer",
            fontFamily:"Segoe UI", fontSize:13, fontWeight: tab===t.id ? 700 : 400,
            color: tab===t.id ? "#6264A7" : "#605e5c",
            borderBottom: tab===t.id ? "2px solid #6264A7" : "2px solid transparent",
            marginBottom:-2, transition:"all 0.15s",
          }}>{t.icon} {t.label}</button>
        ))}
      </div>

      {/* Toast */}
      {toast && (
        <div style={{
          position:"fixed", top:16, right:16, zIndex:999,
          background: toast.ok ? "#DFF6DD" : "#FDE7E9",
          border:`1px solid ${toast.ok ? "#107C10" : "#D83B01"}`,
          color: toast.ok ? "#107C10" : "#D83B01",
          padding:"10px 18px", borderRadius:6, fontSize:13, fontWeight:600,
          boxShadow:"0 4px 12px rgba(0,0,0,0.12)", animation:"fadeIn 0.2s",
        }}>{toast.msg}</div>
      )}

      <div style={{ padding:"24px 28px", maxWidth:960, margin:"0 auto" }}>
        {deleteTarget && (
          <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.28)", zIndex:998, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
            <div style={{ ...card, width:"100%", maxWidth:360 }}>
              <h3 style={{ ...h3, marginBottom:8 }}>Delete Record</h3>
              <div style={{ fontSize:13, color:"#605e5c", marginBottom:14 }}>
                Enter the admin password to delete this leave record.
              </div>
              <input type="password" style={sel} value={deletePassword} autoFocus
                onChange={e => setDeletePassword(e.target.value)} placeholder="Admin password" />
              <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:16 }}>
                <button onClick={() => { setDeleteTarget(null); setDeletePassword(""); }} style={{...btn, background:"#605e5c"}}>Cancel</button>
                <button onClick={deleteRecord} style={{...btn, background:"#D83B01"}}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {approvalTarget && (
          <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.28)", zIndex:998, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
            <div style={{ ...card, width:"100%", maxWidth:360 }}>
              <h3 style={{ ...h3, marginBottom:8 }}>
                {approvalTarget.status === "approved" ? "Approve Application" : "Reject Application"}
              </h3>
              <div style={{ fontSize:13, color:"#605e5c", marginBottom:14 }}>
                Enter the admin password to {approvalTarget.status === "approved" ? "approve" : "reject"} this leave application.
              </div>
              <input type="password" style={sel} value={approvalPassword} autoFocus
                onChange={e => setApprovalPassword(e.target.value)} placeholder="Admin password" />
              <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:16 }}>
                <button onClick={() => { setApprovalTarget(null); setApprovalPassword(""); }} style={{...btn, background:"#605e5c"}}>Cancel</button>
                <button onClick={setStatus} style={{...btn, background: approvalTarget.status === "approved" ? "#107C10" : "#D83B01"}}>
                  {approvalTarget.status === "approved" ? "Approve" : "Reject"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── APPLY ── */}
        {tab === "apply" && (
          <div>
            <h3 style={h3}>Apply for Leave</h3>
            <div style={card}>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:18 }}>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={lbl}>Employee *</label>
                  <select style={sel} value={form.empId} onChange={e => setForm({...form, empId:e.target.value})}>
                    <option value="">Select employee…</option>
                    {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>

                <div>
                  <label style={lbl}>Leave Type *</label>
                  <select style={sel} value={form.type} onChange={e => setForm({...form, type:e.target.value})}>
                    {Object.entries(LEAVE_TYPES).map(([k,v]) => (
                      <option key={k} value={k}>{v.emoji} {v.label}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display:"flex", alignItems:"flex-end" }}>
                  {form.empId && (
                    <div style={{ background:"#f3f2f1", borderRadius:6, padding:"8px 14px", fontSize:13, width:"100%", boxSizing:"border-box" }}>
                      Available balance: <strong style={{ color: balance(form.empId,form.type) < 2 ? "#D83B01" : "#6264A7" }}>
                        {balance(form.empId, form.type)} days
                      </strong>
                    </div>
                  )}
                </div>

                <div>
                  <label style={lbl}>Start Date *</label>
                  <input type="date" style={sel} value={form.start} onChange={e => setForm({...form, start:e.target.value})} />
                </div>
                <div>
                  <label style={lbl}>End Date *</label>
                  <input type="date" style={sel} value={form.end} onChange={e => setForm({...form, end:e.target.value})} />
                </div>

                {form.start && form.end && form.end >= form.start && (
                  <div style={{ gridColumn:"1/-1", background:"#f3f2f1", borderRadius:6, padding:"8px 14px", fontSize:13 }}>
                    Working days requested: <strong style={{ color:"#6264A7" }}>{workDays(form.start, form.end)}</strong>
                  </div>
                )}

                <div style={{ gridColumn:"1/-1" }}>
                  <label style={lbl}>Reason (optional)</label>
                  <textarea style={{...sel, height:72, resize:"vertical"}} value={form.reason}
                    onChange={e => setForm({...form, reason:e.target.value})} placeholder="Add a reason…" />
                </div>
              </div>

              <button onClick={handleSubmit} style={btn}>Submit Application</button>
            </div>

            {/* Leave entitlements info */}
            <div style={{ marginTop:24 }}>
              <h4 style={{ color:"#605e5c", margin:"0 0 12px" }}>Leave Entitlements</h4>
              <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:12 }}>
                {Object.entries(LEAVE_TYPES).map(([k,v]) => (
                  <div key={k} style={{ background:"#fff", borderRadius:8, padding:"14px 16px", borderTop:`3px solid ${v.color}`, boxShadow:"0 1px 4px rgba(0,0,0,0.07)" }}>
                    <div style={{ fontSize:22 }}>{v.emoji}</div>
                    <div style={{ fontWeight:600, fontSize:13, color:v.color, margin:"4px 0 2px" }}>{v.label}</div>
                    <div style={{ fontSize:20, fontWeight:700, color:"#323130" }}>{v.days}</div>
                    <div style={{ fontSize:11, color:"#888" }}>days / year</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── APPROVALS ── */}
        {tab === "approvals" && (
          <div>
            <h3 style={h3}>Pending Approvals</h3>
            {pending.length === 0 ? (
              <div style={{ ...card, textAlign:"center", color:"#888", padding:40 }}>
                <div style={{ fontSize:40 }}>🎉</div>
                <div style={{ marginTop:8 }}>All caught up! No pending applications.</div>
              </div>
            ) : pending.map(a => {
              const e = emp(a.empId);
              const lt = LEAVE_TYPES[a.type];
              return (
                <div key={a.id} style={{ ...card, borderLeft:`4px solid ${lt.color}`, marginBottom:12, padding:"16px 20px" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:12 }}>
                    <div>
                      <div style={{ fontWeight:700, fontSize:15 }}>{e?.name}</div>
                      <div style={{ fontSize:12, color:"#888", marginBottom:8 }}>{e?.email} {e?.title && `· ${e.title}`}</div>
                      <div style={{ display:"flex", flexWrap:"wrap", gap:8, alignItems:"center" }}>
                        <span style={{ background:lt.color, color:"#fff", padding:"2px 10px", borderRadius:12, fontSize:12 }}>{lt.emoji} {lt.label}</span>
                        <span style={{ fontSize:13, color:"#323130" }}>📅 {a.start} → {a.end}</span>
                        <span style={{ fontWeight:700, color:lt.color }}>{a.days} day{a.days!==1?"s":""}</span>
                      </div>
                      {a.reason && <div style={{ marginTop:8, fontSize:13, color:"#605e5c" }}>💬 {a.reason}</div>}
                      <div style={{ marginTop:6, fontSize:11, color:"#aaa" }}>Submitted {new Date(a.submittedAt).toLocaleDateString("en-AU", {day:"numeric",month:"short",year:"numeric"})}</div>
                    </div>
                    <div style={{ display:"flex", gap:8 }}>
                      <button onClick={() => setApprovalTarget({ id: a.id, status: "approved" })} style={{...btn, background:"#107C10", padding:"8px 18px"}}>✅ Approve</button>
                      <button onClick={() => setApprovalTarget({ id: a.id, status: "rejected" })} style={{...btn, background:"#D83B01", padding:"8px 18px"}}>❌ Reject</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── RECORDS ── */}
        {tab === "records" && (
          <div>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16, flexWrap:"wrap", gap:10 }}>
              <h3 style={{...h3, margin:0}}>Leave Records</h3>
              <select style={{...sel, width:"auto", minWidth:180}} value={filterEmp} onChange={e => setFilterEmp(e.target.value)}>
                <option value="">All Employees</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </div>
            {filteredRecords.length === 0 ? (
              <div style={{ ...card, textAlign:"center", color:"#888", padding:40 }}>No records found.</div>
            ) : (
              <div style={{ background:"#fff", borderRadius:8, overflow:"hidden", boxShadow:"0 2px 8px rgba(0,0,0,0.08)" }}>
                <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                  <thead>
                    <tr style={{ background:"#f3f2f1" }}>
                      {["Employee","Leave Type","Start","End","Days","Status","Submitted","Action"].map(h => (
                        <th key={h} style={{ padding:"10px 14px", textAlign:"left", fontWeight:600, color:"#6264A7", borderBottom:"1px solid #edebe9" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...filteredRecords].reverse().map((a, i) => {
                      const e = emp(a.empId);
                      const lt = LEAVE_TYPES[a.type];
                      const sc = { pending:"#f0a500", approved:"#107C10", rejected:"#D83B01" };
                      return (
                        <tr key={a.id} style={{ borderBottom:"1px solid #f3f2f1", background: i%2===0?"#fff":"#fafafa" }}>
                          <td style={{ padding:"10px 14px" }}>
                            <div style={{ fontWeight:500 }}>{e?.name}</div>
                            <div style={{ fontSize:11, color:"#888" }}>{e?.title}</div>
                          </td>
                          <td style={{ padding:"10px 14px" }}>
                            <span style={{ background:lt.color, color:"#fff", padding:"2px 9px", borderRadius:10, fontSize:11 }}>{lt.emoji} {lt.label}</span>
                          </td>
                          <td style={{ padding:"10px 14px" }}>{a.start}</td>
                          <td style={{ padding:"10px 14px" }}>{a.end}</td>
                          <td style={{ padding:"10px 14px", textAlign:"center", fontWeight:700 }}>{a.days}</td>
                          <td style={{ padding:"10px 14px" }}>
                            <span style={{ color:sc[a.status], fontWeight:700, fontSize:12 }}>
                              {a.status==="approved"?"✅":a.status==="rejected"?"❌":"⏳"} {a.status.charAt(0).toUpperCase()+a.status.slice(1)}
                            </span>
                          </td>
                          <td style={{ padding:"10px 14px", color:"#888" }}>{new Date(a.submittedAt).toLocaleDateString("en-AU",{day:"numeric",month:"short",year:"numeric"})}</td>
                          <td style={{ padding:"10px 14px" }}>
                            <button onClick={() => setDeleteTarget(a)} style={{...btn, background:"#605e5c", padding:"6px 12px", fontSize:12}}>Delete</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── SUMMARY ── */}
        {tab === "summary" && (
          <div>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16, flexWrap:"wrap", gap:10 }}>
              <h3 style={{...h3, margin:0}}>Leave Summary & Balances</h3>
              <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                <label style={{ fontSize:13, color:"#605e5c" }}>Month:</label>
                <input type="month" style={{...sel, width:"auto"}} value={filterMonth} onChange={e => setFilterMonth(e.target.value)} />
              </div>
            </div>

            {/* Stats bar */}
            <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:12, marginBottom:20 }}>
              {Object.entries(LEAVE_TYPES).map(([k,v]) => {
                const totalTaken = summaryData.reduce((s,r) => s+r.taken[k], 0);
                return (
                  <div key={k} style={{ background:"#fff", borderRadius:8, padding:"12px 16px", borderTop:`3px solid ${v.color}`, boxShadow:"0 1px 4px rgba(0,0,0,0.07)", textAlign:"center" }}>
                    <div style={{ fontSize:11, color:v.color, fontWeight:600 }}>{v.emoji} {v.label}</div>
                    <div style={{ fontSize:24, fontWeight:700, color:"#323130", margin:"4px 0 0" }}>{totalTaken}</div>
                    <div style={{ fontSize:11, color:"#888" }}>days taken this month</div>
                  </div>
                );
              })}
            </div>

            <div style={{ background:"#fff", borderRadius:8, overflow:"auto", boxShadow:"0 2px 8px rgba(0,0,0,0.08)" }}>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12, minWidth:700 }}>
                <thead>
                  <tr style={{ background:"#6264A7", color:"#fff" }}>
                    <th style={{ padding:"10px 16px", textAlign:"left", position:"sticky", left:0, background:"#6264A7" }}>Employee</th>
                    {Object.entries(LEAVE_TYPES).map(([k,v]) => (
                      <th key={k} colSpan={2} style={{ padding:"10px 8px", textAlign:"center", borderLeft:"1px solid rgba(255,255,255,0.2)" }}>
                        {v.emoji} {v.label}
                      </th>
                    ))}
                  </tr>
                  <tr style={{ background:"#464775", color:"rgba(255,255,255,0.7)", fontSize:11 }}>
                    <th style={{ padding:"5px 16px", position:"sticky", left:0, background:"#464775" }}></th>
                    {Object.keys(LEAVE_TYPES).map(k => (
                      [<th key={`${k}t`} style={{ padding:"5px 8px", textAlign:"center" }}>Taken</th>,
                       <th key={`${k}b`} style={{ padding:"5px 8px", textAlign:"center" }}>Balance</th>]
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summaryData.map((row, i) => (
                    <tr key={row.id} style={{ borderBottom:"1px solid #edebe9", background:i%2===0?"#fff":"#fafafa" }}>
                      <td style={{ padding:"10px 16px", position:"sticky", left:0, background:i%2===0?"#fff":"#fafafa" }}>
                        <div style={{ fontWeight:600, fontSize:13 }}>{row.name}</div>
                        {row.title && <div style={{ fontSize:11, color:"#888" }}>{row.title}</div>}
                      </td>
                      {Object.keys(LEAVE_TYPES).map(k => [
                        <td key={`${k}t`} style={{ padding:"10px 8px", textAlign:"center", color: row.taken[k]>0?"#D83B01":"#aaa", fontWeight: row.taken[k]>0?700:400 }}>{row.taken[k]}</td>,
                        <td key={`${k}b`} style={{ padding:"10px 8px", textAlign:"center", fontWeight:700, color: row.bal[k]<2?"#D83B01":"#107C10" }}>{row.bal[k]}</td>
                      ])}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ marginTop:10, fontSize:11, color:"#aaa" }}>
              Taken = approved leave within selected month · Balance = remaining annual entitlement (all time)
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const h3 = { color:"#6264A7", marginTop:0, marginBottom:16, fontWeight:700, fontSize:17 };
const card = { background:"#fff", borderRadius:8, padding:24, boxShadow:"0 2px 8px rgba(0,0,0,0.08)" };
const lbl = { display:"block", fontSize:12, fontWeight:600, color:"#605e5c", marginBottom:5 };
const sel = { width:"100%", padding:"8px 10px", border:"1px solid #d2d0ce", borderRadius:4, fontFamily:"Segoe UI", fontSize:13, boxSizing:"border-box", background:"#fff" };
const btn = { background:"#6264A7", color:"#fff", border:"none", padding:"10px 24px", borderRadius:4, cursor:"pointer", fontFamily:"Segoe UI", fontSize:13, fontWeight:600 };
