const C = window.APP_CONFIG;
const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY);
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ROLES = { leader: "مدير التطبيق", secretary: "أمين خدمة", assistant_secretary: "مساعد أمين خدمة", servant: "خادم", student: "طالب" };
const LEVELS = ["تمهيدي", "المستوى الأول", "المستوى الثاني", "المستوى الثالث", "المستوى الرابع"];
const SUBJECTS = ["الألحان", "القبطي", "الطقس", "المحفوظات"];
const toEmail = (u) => (u.includes("@") ? u.trim() : `${u.trim().toLowerCase()}@${C.EMAIL_DOMAIN}`);
let me = null; // {id, role, name}
let tab = "home";
let forceStudent = false; // يعرض واجهة الطالب لخادم مسجّل طالبًا
if (C.HERO_IMAGE) { const h = $("#hero"); h.classList.add("img"); h.style.backgroundImage = `url("${C.HERO_IMAGE}")`; }

function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); }
const isSup = () => ["leader", "secretary", "assistant_secretary"].includes(me.role);
const isStaff = () => isSup() || me.role === "servant";
async function q(p) { const r = await p; if (r.error) { toast("خطأ: " + r.error.message); console.error(r.error); return []; } return r.data ?? []; }

/* ---------- الدخول ---------- */
$("#login").onsubmit = async (e) => {
  e.preventDefault(); $("#err").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: toEmail($("#u").value), password: $("#p").value });
  if (error) { $("#err").textContent = "اسم المستخدم أو كلمة المرور غير صحيحة"; return; }
  await boot();
};
$("#out").onclick = async () => { await sb.auth.signOut(); location.reload(); };

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const { data: r } = await sb.from("user_roles").select("role,full_name").eq("user_id", session.user.id).maybeSingle();
  if (!r) { await sb.auth.signOut(); $("#err").textContent = "هذا الحساب بدون صلاحية. راجع الإدارة."; return; }
  const { data: mm } = r.role === "student" ? { data: [] } : await sb.from("class_members").select("class_id").eq("profile_id", session.user.id).limit(1);
  me = { id: session.user.id, role: r.role, name: r.full_name, member: !!(mm && mm.length) };
  $("#splash").hidden = true; $("#app").hidden = false;
  $("#who").textContent = `${me.name} · ${ROLES[me.role]}`;
  $("#title").textContent = isSup() ? "إدارة مدرسة الشمامسة" : "مدرسة الشمامسة";
  buildTabs(); go("home");
  if (!$("#mypw")) { const b = document.createElement("button"); b.id = "mypw"; b.className = "link"; b.textContent = "كلمة مروري"; $("#out").before(b);
    b.onclick = async () => { const pw = prompt("كلمة المرور الجديدة (6 أحرف على الأقل):"); if (!pw) return; if (pw.length < 6) return toast("كلمة المرور 6 أحرف على الأقل"); const { error } = await sb.auth.updateUser({ password: pw }); error ? toast(error.message) : toast("تم تغيير كلمة مرورك"); }; }
}

const TABS = () => {
  const t = [["home", "الرئيسية"], ["schedule", "الجدول"], ["curriculum", "المناهج"], ["assignments", "الواجبات"], ["attendance", "الحضور"]];
  if (me.role === "student") return [["home", "صفحتي"], ["schedule", "الجدول"], ["curriculum", "المناهج"], ["assignments", "الواجبات"], ["attendance", "حضوري"], ["grades", "درجاتي"]];
  t.push(["grades", "الدرجات"]);
  if (isSup()) t.push(["students", "الطلاب"], ["staff", "الخدام"], ["staffatt", "حضور الخدام"], ["classes", "الفصول"]);
  if (me.member) t.push(["s_attendance", "حضوري كطالب"], ["s_assignments", "واجباتي كطالب"], ["s_grades", "درجاتي كطالب"]);
  if (isStaff()) t.push(["import", "استيراد Excel"]);
  return t.filter(([k]) => k !== "import" || isSup());
};
function buildTabs() { $("#tabs").innerHTML = TABS().map(([k, l]) => `<button data-k="${k}">${l}</button>`).join(""); $("#tabs").onclick = (e) => e.target.dataset.k && go(e.target.dataset.k); }
function go(k) {
  tab = k; forceStudent = k.startsWith("s_"); const key = forceStudent ? k.slice(2) : k;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.k === k));
  $("#view").innerHTML = '<p class="mut" style="padding:16px">جارٍ التحميل…</p>';
  ({ home, schedule, curriculum, assignments, attendance, students, staff, staffatt, grades, classes, import: importView })[key]();
}
const view = (h) => ($("#view").innerHTML = h);
const fmtD = (d) => (d ? new Date(d + "T00:00").toLocaleDateString("ar-EG", { day: "numeric", month: "numeric" }) : "");
const fmtDL = (d) => (d ? new Date(d + "T00:00").toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" }) : "");
const opts = (arr, sel) => arr.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v == sel ? "selected" : ""}>${esc(l)}</option>`; }).join("");

/* ---------- الرئيسية ---------- */
async function home() {
  const [ann, prof, sched] = await Promise.all([
    q(sb.from("announcements").select("*").order("created_at", { ascending: false }).limit(10)),
    me.role === "student" ? q(sb.from("profiles").select("*").eq("id", me.id)) : [],
    q(sb.from("schedule_items").select("*").gte("session_date", new Date().toISOString().slice(0, 10)).order("session_date").limit(3)),
  ]);
  const p = prof[0];
  view(`
  ${p ? `<div class="card"><h3>${esc(p.full_name)}</h3><span class="pill">${esc(p.level || "—")}</span> <span class="pill">السنة ${esc(p.level_year ?? "—")}</span></div>` : ""}
  <div class="card"><h3>الحصص القادمة</h3>${sched.length ? sched.map((s) => `<div class="${s.is_cancelled ? "cancel" : ""}">📅 ${fmtDL(s.session_date)} — ${esc(s.subject || "")} ${esc(s.lesson_title || "")} <span class="mut">${esc(s.location || "")}</span>${s.is_cancelled ? " <b class='bad'>(ملغاة)</b>" : ""}</div>`).join("") : '<span class="mut">لا توجد حصص قادمة</span>'}</div>
  <div class="card"><h3>الإعلانات والتحديثات</h3>${ann.map((a) => `<p><b>${esc(a.title)}</b><br>${esc(a.body)}<br><small class="mut">${new Date(a.created_at).toLocaleDateString("ar-EG")}</small></p>`).join("") || '<span class="mut">لا توجد إعلانات</span>'}
  ${isSup() ? `<hr><form id="annf"><label>عنوان<input name="title" required></label><label>النص<textarea name="body"></textarea></label><button class="btn sm">نشر إعلان</button></form>` : ""}</div>`);
  const f = $("#annf"); if (f) f.onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); const { error } = await sb.from("announcements").insert({ ...d, created_by: me.id }); error ? toast(error.message) : (toast("تم النشر"), home()); };
}

/* ---------- الجدول ---------- */
async function schedule() {
  const [rows, classes, servants] = await Promise.all([
    q(sb.from("schedule_items").select("*, classes(name), profiles:servant_id(full_name)").order("session_date")),
    isSup() ? q(sb.from("classes").select("id,name")) : [],
    isSup() ? q(sb.from("profiles").select("id,full_name").in("role", ["servant", "secretary", "assistant_secretary"])) : [],
  ]);
  view(`${isSup() ? `<div class="card"><h3>إضافة حصص</h3><form id="sf"><div class="row">
    <label>الفصل<select name="class_id">${opts(classes.map((c) => [c.id, c.name]))}</select></label>
    <label>المادة<select name="subject">${opts(SUBJECTS)}</select></label>
    <label>الخادم<select name="servant_id"><option value="">—</option>${opts(servants.map((s) => [s.id, s.full_name]))}</select></label>
    <label>المكان<input name="location"></label>
    <label>أول سبت/تاريخ<input type="date" name="date" required></label>
    <label>عدد الحصص الأسبوعية<input type="number" name="n" value="10" min="1" max="40"></label></div>
    <button class="btn sm">إنشاء الحصص</button></form></div>` : ""}
  <div class="card tw"><table><tr><th>التاريخ</th><th>المادة</th><th>الفصل</th><th>الخادم</th><th>المكان</th>${isSup() ? "<th></th>" : ""}</tr>
  ${rows.map((s) => `<tr class="${s.is_cancelled ? "cancel" : ""}"><td>${fmtDL(s.session_date)}</td><td>${esc(s.subject)}</td><td>${esc(s.classes?.name)}</td><td>${esc(s.profiles?.full_name)}</td><td>${esc(s.location)}</td>
  ${isSup() ? `<td><button class="btn sm ghost" data-c="${s.id}" data-v="${s.is_cancelled}">${s.is_cancelled ? "تفعيل" : "إلغاء اليوم"}</button></td>` : ""}</tr>`).join("")}</table></div>`);
  const f = $("#sf"); if (f) f.onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f)); const out = [];
    for (let i = 0; i < +d.n; i++) { const dt = new Date(d.date + "T00:00:00Z"); dt.setUTCDate(dt.getUTCDate() + 7 * i); out.push({ session_date: dt.toISOString().slice(0, 10), subject: d.subject, class_id: d.class_id || null, servant_id: d.servant_id || null, location: d.location || null }); }
    const { error } = await sb.from("schedule_items").insert(out); error ? toast(error.message) : (toast("تم إنشاء الحصص"), schedule());
  };
  document.querySelectorAll("[data-c]").forEach((b) => (b.onclick = async () => { const { error } = await sb.from("schedule_items").update({ is_cancelled: b.dataset.v !== "true" }).eq("id", b.dataset.c); error ? toast(error.message) : schedule(); }));
}

/* ---------- المناهج ---------- */
async function curriculum() {
  const rows = await q(sb.from("curriculum_items").select("*").order("subject").order("term"));
  const admin = isSup();
  view(`${admin ? `<div class="card"><h3>إضافة منهج</h3><form id="cf"><div class="row">
   <label>العنوان<input name="title" required></label><label>المادة<select name="subject">${opts(SUBJECTS)}</select></label>
   <label>الترم<select name="term">${opts([1, 2, 3])}</select></label><label>المستوى<select name="level">${opts(LEVELS)}</select></label></div>
   <label>المحتوى (كلمات قبطية/عربية/شرح/نص المحفوظ)<textarea name="content" rows="4"></textarea></label>
   <label>رابط ملف أو تسجيل صوتي<input name="file_url" type="url"></label><button class="btn sm">حفظ</button></form></div>` : ""}
  ${SUBJECTS.map((s) => `<div class="card"><h3>${s}</h3>${[1, 2, 3].map((t) => { const r = rows.filter((x) => x.subject === s && x.term === t); return r.length ? `<b>الترم ${t}</b>${r.map((x) => `<details><summary>${esc(x.title)} <span class="pill">${esc(x.level)}</span></summary><p style="white-space:pre-wrap">${esc(x.content)}</p>${x.file_url ? `<audio controls src="${esc(x.file_url)}" style="width:100%"></audio><br><a href="${esc(x.file_url)}" target="_blank" rel="noopener">فتح الملف</a>` : ""}${admin ? `<br><button class="btn sm ghost" data-d="${x.id}">حذف</button>` : ""}</details>`).join("")}` : ""; }).join("") || ""}</div>`).join("")}`);
  const f = $("#cf"); if (f) f.onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); d.term = +d.term; d.created_by = me.id; if (!d.file_url) delete d.file_url; const { error } = await sb.from("curriculum_items").insert(d); error ? toast(error.message) : (toast("تمت الإضافة"), curriculum()); };
  document.querySelectorAll("[data-d]").forEach((b) => (b.onclick = async () => { if (confirm("حذف هذا العنصر؟")) { await sb.from("curriculum_items").delete().eq("id", b.dataset.d); curriculum(); } }));
}

/* ---------- الحضور ---------- */
async function classPicker(cb) {
  const cls = await q(sb.from("classes").select("id,name,level").order("name"));
  if (!cls.length) { view('<div class="card mut">لا توجد فصول بعد.</div>'); return; }
  view(`<div class="card"><label>الفصل<select id="cp">${opts(cls.map((c) => [c.id, c.name]))}</select></label></div><div id="inner"></div>`);
  $("#cp").onchange = () => cb($("#cp").value); cb($("#cp").value);
}
async function attendance() {
  if (me.role === "student" || forceStudent) {
    const rows = await q(sb.from("attendance_records").select("status, schedule_items(session_date,subject)").eq("student_id", me.id));
    const p = rows.filter((r) => r.status === "present").length;
    return view(`<div class="card"><h3>نسبة حضوري: <span class="ok">${rows.length ? Math.round((p / rows.length) * 100) : 0}%</span></h3><div class="tw"><table><tr><th>التاريخ</th><th>المادة</th><th>الحالة</th></tr>${rows.map((r) => `<tr><td>${fmtD(r.schedule_items?.session_date)}</td><td>${esc(r.schedule_items?.subject)}</td><td>${r.status === "present" ? '<span class="ok">حاضر</span>' : r.status === "excused" ? "معتذر" : '<span class="bad">غائب</span>'}</td></tr>`).join("")}</table></div></div>`);
  }
  classPicker(async (cid) => {
    const [sess, mem] = await Promise.all([q(sb.from("schedule_items").select("*").eq("class_id", cid).order("session_date")), q(sb.from("class_members").select("profile_id, profiles(full_name)").eq("class_id", cid))]);
    const att = sess.length ? await q(sb.from("attendance_records").select("*").in("schedule_id", sess.map((s) => s.id))) : [];
    const map = {}; att.forEach((a) => (map[a.schedule_id + a.student_id] = a.status));
    const live = sess.filter((s) => !s.is_cancelled);
    $("#inner").innerHTML = `<div class="card tw"><table><tr><th class="n">الطالب</th>${sess.map((s) => `<th class="${s.is_cancelled ? "cancel" : ""}">${fmtD(s.session_date)}</th>`).join("")}<th>النسبة</th></tr>
    ${mem.map((m) => { const pr = live.filter((s) => map[s.id + m.profile_id] === "present").length; return `<tr><td class="n">${esc(m.profiles?.full_name)}</td>${sess.map((s) => `<td>${s.is_cancelled ? "—" : `<input type="checkbox" style="width:auto" data-s="${s.id}" data-p="${m.profile_id}" ${map[s.id + m.profile_id] === "present" ? "checked" : ""}>`}</td>`).join("")}<td><b>${live.length ? Math.round((pr / live.length) * 100) : 0}%</b></td></tr>`; }).join("")}</table></div>`;
    $("#inner").onchange = async (e) => { const t = e.target; if (!t.dataset.s) return; const { error } = await sb.from("attendance_records").upsert({ schedule_id: t.dataset.s, student_id: t.dataset.p, status: t.checked ? "present" : "absent" }, { onConflict: "schedule_id,student_id" }); error ? (toast(error.message), (t.checked = !t.checked)) : toast("تم الحفظ"); };
  });
}

/* ---------- الواجبات (من 5 درجات) ---------- */
async function assignments() {
  if (me.role === "student" || forceStudent) {
    const [as, sub] = await Promise.all([q(sb.from("assignments").select("*").order("due_date")), q(sb.from("assignment_submissions").select("*").eq("student_id", me.id))]);
    const sm = Object.fromEntries(sub.map((s) => [s.assignment_id, s])); const tot = sub.reduce((a, s) => a + (+s.grade || 0), 0);
    return view(`<div class="card"><h3>مجموع الواجبات: ${tot}</h3><div class="tw"><table><tr><th>الواجب</th><th>التسليم</th><th>الحالة</th><th>الدرجة</th></tr>${as.map((a) => `<tr><td>${esc(a.title)}</td><td>${fmtD(a.due_date)}</td><td>${sm[a.id] ? '<span class="ok">تم</span>' : '<span class="bad">لم يُسلَّم</span>'}</td><td>${sm[a.id]?.grade ?? "—"} / ${a.max_grade}</td></tr>`).join("")}</table></div></div>`);
  }
  classPicker(async (cid) => {
    const [as, mem] = await Promise.all([q(sb.from("assignments").select("*").eq("class_id", cid).order("due_date")), q(sb.from("class_members").select("profile_id, profiles(full_name)").eq("class_id", cid))]);
    const sub = as.length ? await q(sb.from("assignment_submissions").select("*").in("assignment_id", as.map((a) => a.id))) : [];
    const m = {}; sub.forEach((s) => (m[s.assignment_id + s.student_id] = s));
    $("#inner").innerHTML = `<div class="card"><h3>واجب جديد</h3><form id="af" class="row"><label>العنوان<input name="title" required></label><label>تاريخ التسليم<input type="date" name="due_date"></label><button class="btn sm">إضافة</button></form></div>
    <div class="card tw"><table><tr><th class="n">الطالب</th>${as.map((a) => `<th>${esc(a.title)}<br><small>${fmtD(a.due_date)} (من ${a.max_grade})</small></th>`).join("")}<th>المجموع</th></tr>
    ${mem.map((s) => { const t = as.reduce((x, a) => x + (+m[a.id + s.profile_id]?.grade || 0), 0); return `<tr><td class="n">${esc(s.profiles?.full_name)}</td>${as.map((a) => `<td><input type="number" min="0" max="${a.max_grade}" step="0.5" style="width:70px" data-a="${a.id}" data-s="${s.profile_id}" value="${m[a.id + s.profile_id]?.grade ?? ""}"></td>`).join("")}<td><b>${t}</b></td></tr>`; }).join("")}</table></div>`;
    $("#af").onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); if (!d.due_date) delete d.due_date; const { error } = await sb.from("assignments").insert({ ...d, class_id: cid, max_grade: 5, created_by: me.id }); error ? toast(error.message) : assignments();};
    $("#inner").onchange = async (e) => { const t = e.target; if (!t.dataset.a) return; let g = t.value === "" ? null : Math.max(0, Math.min(+t.max, +t.value)); const { error } = await sb.from("assignment_submissions").upsert({ assignment_id: t.dataset.a, student_id: t.dataset.s, grade: g }, { onConflict: "assignment_id,student_id" }); error ? toast(error.message) : toast("تم الحفظ"); };
  });
}

/* ---------- الطلاب / الخدام ---------- */
async function callCreate(body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${C.SUPABASE_URL}/functions/v1/create-user`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: C.SUPABASE_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "تعذر إنشاء المستخدم"); return j;
}
function addForm(role) {
  return `<div class="card"><h3>إضافة ${role === "student" ? "طالب" : "خادم"}</h3><form id="nf"><div class="row">
  <label>الاسم<input name="full_name" required></label><label>اسم المستخدم (إنجليزي)<input name="username" required pattern="[A-Za-z0-9._-]{3,30}"></label>
  <label>كلمة المرور<input name="password" type="password" minlength="6" required></label><label>الهاتف<input name="phone"></label>
  ${role === "student" ? `<label>العمر<input name="age" type="number"></label><label>العنوان<input name="address"></label><label>هاتف ولي الأمر<input name="guardian_phone"></label>
  <label>المستوى<select name="level">${opts(LEVELS)}</select></label><label>سنة المستوى<select name="level_year">${opts([1, 2, 3, 4])}</select></label>` : `<label>الدور<select name="role">${opts([["servant", "خادم"], ["assistant_secretary", "مساعد أمين خدمة"], ["secretary", "أمين خدمة"], ...(me.role === "leader" ? [["leader", "مدير التطبيق"]] : [])])}</select></label>`}</div>
  <button class="btn sm">إضافة</button></form></div>`;
}
function bindAdd(role, refresh) {
  $("#nf").onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); d.role = d.role || role; ["age", "level_year"].forEach((k) => d[k] ? (d[k] = +d[k]) : delete d[k]);
    try { await callCreate(d); toast("تمت الإضافة"); refresh(); } catch (er) { toast(er.message); } };
}
async function callDelete(ids) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${C.SUPABASE_URL}/functions/v1/delete-user`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: C.SUPABASE_KEY }, body: JSON.stringify({ ids }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "تعذر الحذف"); return j;
}
const selBox = (id, dis) => `<input type="checkbox" class="sel" data-id="${id}" ${dis ? "disabled" : ""} style="width:auto;margin:0 0 0 6px">`;
const delBtn = () => `<div style="margin-bottom:8px"><button class="btn sm ghost" id="delsel" disabled>حذف المحدّدين (0)</button></div>`;
function bindDelete(refresh) {
  const box = $("#view .tw"), btn = $("#delsel"), all = $("#selall");
  const sync = () => { const n = box.querySelectorAll(".sel:checked").length; btn.disabled = !n; btn.textContent = `حذف المحدّدين (${n})`; };
  box.addEventListener("change", (e) => { if (e.target.id === "selall") box.querySelectorAll(".sel:not(:disabled)").forEach((c) => (c.checked = all.checked)); if (e.target.id === "selall" || e.target.classList.contains("sel")) sync(); });
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-pw]"); if (!b) return;
    const pw = prompt("كلمة المرور الجديدة (6 أحرف على الأقل):"); if (!pw) return;
    if (pw.length < 6) return toast("كلمة المرور 6 أحرف على الأقل");
    try { const { data: { session } } = await sb.auth.getSession();
      const r = await fetch(`${C.SUPABASE_URL}/functions/v1/set-password`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: C.SUPABASE_KEY }, body: JSON.stringify({ id: b.dataset.pw, password: pw }) });
      const j = await r.json().catch(() => ({})); r.ok ? toast("تم تغيير كلمة المرور") : toast(j.error || "تعذر التغيير"); } catch (er) { toast(er.message); }
  });
  btn.onclick = async () => {
    const ids = [...box.querySelectorAll(".sel:checked")].map((c) => c.dataset.id);
    if (!ids.length || !confirm(`سيتم حذف ${ids.length} حساب نهائيًا مع حضورهم وواجباتهم ودرجاتهم، ولا يمكن التراجع. هل أنت متأكد؟`)) return;
    btn.disabled = true;
    try { const j = await callDelete(ids); toast(j.failed?.length ? `تم حذف ${j.deleted}، وتعذر ${j.failed.length}: ${j.failed[0].error}` : `تم حذف ${j.deleted} حساب`); } catch (er) { toast(er.message); }
    refresh();
  };
}
const ed = (id, f, v, dis) => `<input data-f="${f}" data-id="${id}" value="${esc(v)}" ${dis ? "disabled" : ""} style="min-width:150px">`;
async function saveField(t) {
  const f = t.dataset.f, id = t.dataset.id, v = t.value.trim();
  if (f === "full_name" && !v) { toast("الاسم مطلوب"); return; }
  const val = f === "level_year" ? +t.value : f === "level" ? t.value : v || null;
  const a = await sb.from("profiles").update({ [f]: val }).eq("id", id).select("id");
  if (a.error) return toast(a.error.message);
  if (!a.data.length) return toast("غير مسموح لك بتعديل هذا الحساب");
  if (f === "full_name") { const b = await sb.from("user_roles").update({ full_name: v }).eq("user_id", id); if (b.error) return toast(b.error.message); }
  toast("تم التعديل");
}
async function students() {
  const [rows, cls] = await Promise.all([q(sb.from("profiles").select("*").eq("role", "student").order("full_name")), q(sb.from("classes").select("id,name"))]);
  const mem = await q(sb.from("class_members").select("profile_id,class_id"));
  const cm = Object.fromEntries(mem.map((m) => [m.profile_id, m.class_id]));
  view(`${addForm("student")}<div class="card tw"><h3>الطلاب (${rows.length})</h3>${delBtn()}<table><tr><th class="n"><input type="checkbox" id="selall" style="width:auto;margin:0 0 0 6px">الاسم</th><th>المستوى</th><th>السنة</th><th>الفصل</th><th>هاتف</th><th>ولي الأمر</th><th>كلمة المرور</th></tr>
  ${rows.map((s) => `<tr><td class="n">${selBox(s.id)}${ed(s.id, "full_name", s.full_name)}</td><td><select data-f="level" data-id="${s.id}">${opts(LEVELS, s.level)}</select></td><td><select data-f="level_year" data-id="${s.id}">${opts([1, 2, 3, 4], s.level_year)}</select></td>
  <td><select data-m="${s.id}"><option value="">—</option>${opts(cls.map((c) => [c.id, c.name]), cm[s.id])}</select></td><td>${ed(s.id, "phone", s.phone)}</td><td>${ed(s.id, "guardian_phone", s.guardian_phone)}</td><td><button class="btn sm ghost" data-pw="${s.id}">تعيين</button></td></tr>`).join("")}</table></div>`);
  bindAdd("student", students); bindDelete(students);
  $("#view").onchange = async (e) => { const t = e.target;
    if (t.dataset.f) return saveField(t);
    if (t.dataset.m !== undefined && t.dataset.m) { await sb.from("class_members").delete().eq("profile_id", t.dataset.m); if (t.value) { const { error } = await sb.from("class_members").insert({ profile_id: t.dataset.m, class_id: t.value }); error ? toast(error.message) : toast("تم تعيين الفصل"); } } };
}
async function staff() {
  const rows = await q(sb.from("profiles").select("*").in("role", ["leader", "servant", "secretary", "assistant_secretary"]).order("full_name"));
  const [cls, mem] = await Promise.all([q(sb.from("classes").select("id,name").order("name")), q(sb.from("class_members").select("profile_id,class_id"))]);
  const cm = Object.fromEntries(mem.map((m) => [m.profile_id, m.class_id]));
  const roleOpts = [["servant", "خادم"], ["assistant_secretary", "مساعد أمين خدمة"], ["secretary", "أمين خدمة"], ...(me.role === "leader" ? [["leader", "مدير التطبيق"]] : [])];
  view(`${addForm("servant")}<div class="card tw"><h3>الخدام والإدارة (${rows.length})</h3>${delBtn()}<table><tr><th class="n"><input type="checkbox" id="selall" style="width:auto;margin:0 0 0 6px">الاسم</th><th>التصنيف</th><th>هاتف</th><th>طالب في فصل</th><th>كلمة المرور</th></tr>
  ${rows.map((s) => `<tr><td class="n">${selBox(s.id, s.id === me.id || (s.role === "leader" && me.role !== "leader"))}${ed(s.id, "full_name", s.full_name, s.role === "leader" && me.role !== "leader")}</td><td><select data-r="${s.id}" ${s.role === "leader" && me.role !== "leader" ? "disabled" : ""}>${opts(roleOpts, s.role)}</select></td><td>${ed(s.id, "phone", s.phone, s.role === "leader" && me.role !== "leader")}</td><td><select data-m="${s.id}"><option value="">—</option>${opts(cls.map((c) => [c.id, c.name]), cm[s.id])}</select></td><td><button class="btn sm ghost" data-pw="${s.id}" ${s.role === "leader" && me.role !== "leader" && s.id !== me.id ? "disabled" : ""}>تعيين</button></td></tr>`).join("")}</table></div>`);
  bindAdd("servant", staff); bindDelete(staff);
  $("#view").onchange = async (e) => { const t = e.target; if (t.dataset.f) return saveField(t);
    if (t.dataset.m) { await sb.from("class_members").delete().eq("profile_id", t.dataset.m); if (t.value) { const { error } = await sb.from("class_members").insert({ profile_id: t.dataset.m, class_id: t.value }); return error ? toast(error.message) : toast("تم تسجيله طالبًا في الفصل"); } return toast("تم إلغاء تسجيله كطالب"); }
    if (!t.dataset.r) return; const a = await sb.from("user_roles").update({ role: t.value }).eq("user_id", t.dataset.r); const b = await sb.from("profiles").update({ role: t.value }).eq("id", t.dataset.r); a.error || b.error ? toast((a.error || b.error).message) : toast("تم تغيير التصنيف"); };
}
async function classes() {
  const rows = await q(sb.from("classes").select("*").order("name"));
  view(`<div class="card"><h3>فصل جديد</h3><form id="clf" class="row"><label>الاسم<input name="name" required></label><label>المستوى<select name="level">${opts(LEVELS)}</select></label><label>السنة الدراسية<input name="school_year" placeholder="2026/2027"></label><button class="btn sm">إضافة</button></form></div>
  <div class="card tw"><table><tr><th>الفصل</th><th>المستوى</th><th>السنة</th></tr>${rows.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.level)}</td><td>${esc(c.school_year)}</td></tr>`).join("")}</table></div>`);
  $("#clf").onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.from("classes").insert(Object.fromEntries(new FormData(e.target))); error ? toast(error.message) : classes(); };
}

/* ---------- استيراد Excel ---------- */
function importView() {
  view(`<div class="card"><h3>استيراد الطلاب من Excel</h3><p class="mut">الأعمدة: الاسم، اسم المستخدم، كلمة المرور، العمر، رقم الهاتف، العنوان، رقم هاتف ولي الأمر، المستوى، سنة المستوى، الفصل (اختياري: اكتب اسم الفصل كما هو في التطبيق ليتسجّل الطالب فيه تلقائيًا)</p>
  <button class="btn sm alt" id="tpl">تنزيل نموذج فارغ</button><br><br><input type="file" id="xf" accept=".xlsx,.xls,.csv"><div id="log" style="margin-top:10px;white-space:pre-wrap"></div></div>`);
  const H = ["الاسم", "اسم المستخدم", "كلمة المرور", "العمر", "رقم الهاتف", "العنوان", "رقم هاتف ولي الأمر", "المستوى", "سنة المستوى", "الفصل"];
  $("#tpl").onclick = () => { const ws = XLSX.utils.aoa_to_sheet([H]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "الطلاب"); XLSX.writeFile(wb, "students-template.xlsx"); };
  $("#xf").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; const wb = XLSX.read(await f.arrayBuffer()); const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
    const log = $("#log"); log.textContent = `قراءة ${rows.length} صف…\n`; let ok = 0;
    const clsRows = await q(sb.from("classes").select("id,name"));
    const enroll = async (pid, r, i) => { const cn = String(r["الفصل"] ?? "").trim(); if (!cn) return; const c = clsRows.find((x) => x.name === cn); if (!c) { log.textContent += `صف ${i + 2}: الفصل «${cn}» غير موجود، تمت إضافة الطالب بدون فصل\n`; return; } const { error } = await sb.from("class_members").insert({ profile_id: pid, class_id: c.id }); if (error) log.textContent += `صف ${i + 2}: تعذر تسجيله في الفصل: ${error.message}\n`; };
    for (const [i, r] of rows.entries()) {
      try { const res = await callCreate({ full_name: String(r["الاسم"] ?? "").trim(), username: String(r["اسم المستخدم"] ?? "").trim(), password: String(r["كلمة المرور"] ?? ""), age: r["العمر"] ? +r["العمر"] : undefined, phone: r["رقم الهاتف"] ? String(r["رقم الهاتف"]) : undefined, address: r["العنوان"], guardian_phone: r["رقم هاتف ولي الأمر"] ? String(r["رقم هاتف ولي الأمر"]) : undefined, level: r["المستوى"], level_year: r["سنة المستوى"] ? +r["سنة المستوى"] : undefined, role: "student" }); await enroll(res.id, r, i); ok++; }
      catch (er) { log.textContent += `صف ${i + 2}: ${er.message}\n`; }
    }
    log.textContent += `تم استيراد ${ok} من ${rows.length}`;
  };
}

/* ---------- حضور الخدام (بدون درجات) ---------- */
async function staffatt() {
  classPicker(async (cid) => {
    const [sess, st] = await Promise.all([q(sb.from("schedule_items").select("*").eq("class_id", cid).order("session_date")), q(sb.from("profiles").select("id,full_name,role").in("role", ["servant", "secretary", "assistant_secretary"]).order("full_name"))]);
    const att = sess.length ? await q(sb.from("staff_attendance").select("*").in("schedule_id", sess.map((x) => x.id))) : [];
    const map = {}; att.forEach((a) => (map[a.schedule_id + a.staff_id] = a.status));
    const live = sess.filter((x) => !x.is_cancelled);
    $("#inner").innerHTML = `<div class="card tw"><h3>حضور الخدام وأمناء الخدمة</h3><table><tr><th class="n">الاسم</th>${sess.map((x) => `<th class="${x.is_cancelled ? "cancel" : ""}">${fmtD(x.session_date)}</th>`).join("")}<th>النسبة</th></tr>
    ${st.map((m) => { const pr = live.filter((x) => map[x.id + m.id] === "present").length; return `<tr><td class="n">${esc(m.full_name)} <span class="pill">${ROLES[m.role]}</span></td>${sess.map((x) => `<td>${x.is_cancelled ? "—" : `<input type="checkbox" style="width:auto" data-s="${x.id}" data-p="${m.id}" ${map[x.id + m.id] === "present" ? "checked" : ""}>`}</td>`).join("")}<td><b>${live.length ? Math.round((pr / live.length) * 100) : 0}%</b></td></tr>`; }).join("")}</table></div>`;
    $("#inner").onchange = async (e) => { const t = e.target; if (!t.dataset.s) return; const { error } = await sb.from("staff_attendance").upsert({ schedule_id: t.dataset.s, staff_id: t.dataset.p, status: t.checked ? "present" : "absent" }, { onConflict: "schedule_id,staff_id" }); error ? (toast(error.message), (t.checked = !t.checked)) : toast("تم الحفظ"); };
  });
}

/* ---------- الدرجات (تعديلها لمدير التطبيق فقط) ---------- */
async function grades() {
  const tbl = (rows, term) => { const g = {}; rows.filter((r) => r.term === term).forEach((r) => (g[r.subject] = r)); const tot = SUBJECTS.reduce((a, s) => a + (+g[s]?.grade || 0), 0), mx = SUBJECTS.reduce((a, s) => a + (+(g[s]?.max_grade ?? 20)), 0); return { g, tot, mx }; };
  if (me.role === "student" || forceStudent) {
    const rows = await q(sb.from("term_grades").select("*").eq("student_id", me.id));
    return view([1, 2, 3].map((t) => { const { g, tot, mx } = tbl(rows, t); return `<div class="card"><h3>الترم ${t} — المجموع ${tot} / ${mx}</h3><div class="tw"><table><tr>${SUBJECTS.map((s) => `<th>${s}</th>`).join("")}</tr><tr>${SUBJECTS.map((s) => `<td>${g[s] ? g[s].grade + " / " + g[s].max_grade : "—"}</td>`).join("")}</tr></table></div></div>`; }).join(""));
  }
  const canEdit = me.role === "leader";
  classPicker(async (cid) => {
    const mem = await q(sb.from("class_members").select("profile_id, profiles(full_name)").eq("class_id", cid));
    const rows = mem.length ? await q(sb.from("term_grades").select("*").in("student_id", mem.map((m) => m.profile_id))) : [];
    $("#inner").innerHTML = `<div class="card"><label>الترم<select id="tm">${opts([1, 2, 3])}</select></label></div><div id="gt"></div>`;
    const draw = () => { const term = +$("#tm").value;
      $("#gt").innerHTML = `<div class="card tw"><table><tr><th class="n">الطالب</th>${SUBJECTS.map((s) => `<th>${s}</th>`).join("")}<th>المجموع</th></tr>
      ${mem.map((m) => { const mine = rows.filter((r) => r.student_id === m.profile_id), { g, tot, mx } = tbl(mine, term); return `<tr><td class="n">${esc(m.profiles?.full_name)}</td>${SUBJECTS.map((s) => `<td>${canEdit ? `<input type="number" min="0" step="0.5" style="width:80px" data-sid="${m.profile_id}" data-sub="${s}" value="${g[s]?.grade ?? ""}">` : (g[s]?.grade ?? "—")}</td>`).join("")}<td><b>${tot} / ${mx}</b></td></tr>`; }).join("")}</table></div>${canEdit ? "" : '<p class="mut" style="margin:8px 14px">تعديل الدرجات لمدير التطبيق فقط.</p>'}`; };
    draw(); $("#tm").onchange = draw;
    $("#gt").onchange = async (e) => { const t = e.target; if (!t.dataset.sid) return; const term = +$("#tm").value;
      const { data, error } = await sb.from("term_grades").upsert({ student_id: t.dataset.sid, term, subject: t.dataset.sub, grade: +t.value || 0, updated_by: me.id }, { onConflict: "student_id,term,subject" }).select().single();
      if (error) return toast(error.message); const i = rows.findIndex((r) => r.student_id === data.student_id && r.term === term && r.subject === data.subject); i >= 0 ? (rows[i] = data) : rows.push(data); toast("تم الحفظ"); draw(); };
  });
}

boot();
