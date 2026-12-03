// Realm: 이 화면(뷰어)에서 누른다 → Buzz의 GM 에이전트가 한 턴 진행한다 → 플러그인이 Notion에 기록한다.
// GM은 채널에 글을 쓰지 않고 realm_turn 도구로 장면을 돌려준다(글을 긁어 읽지 않으므로 JSON이 깨질 일이 없다).
// 처음 켜면 스스로 준비한다: GM 에이전트·GM을 부를 대화방·모바일 열쇠를 만들고, 노션 토큰만 받으면 Realm DB를 찾아낸다.
export const inject = ["react", "pages", "agents", "host", "relay"];

const STORE = "cy.realm.state";
const BRIDGE = "https://realm-live.csky-proto.workers.dev"; // 모바일 웹 화면과 잇는 다리
const BG_NAMES = ["bg_lighthouse_night", "bg_harbor_day", "bg_archive_candle", "bg_chapel_storm"];
const GM_NAME = "Realm GM";
// Notion DB는 제목으로 찾는다(템플릿을 복제하면 제목이 그대로다)
const DS_TITLES = { scene: "씬 로그", chars: "등장인물", lore: "세계관 백과", lab: "연구소 로그" };
export const DEFAULTS = { gm: "", channel: "", root: "", ds: null };
const MODE = { dialogue: "대화", choice: "선택지", explore: "탐색", event: "이벤트" };
const MOOD = { neutral: "평온", smile: "기쁨", worried: "걱정", angry: "분노", sad: "슬픔", surprised: "놀람" };
const EXPR = { neutral: "…", smile: "웃음", worried: "걱정", angry: "분노", sad: "슬픔", surprised: "놀람" };

const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
const str = (x) => (typeof x === "string" ? x : x == null ? "" : String(x));
const sign = (o) => Object.entries(o).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(", ") || "없음";
// Notion 글 칸은 조각당 2000자까지다
const rich = (s) => (str(s).match(/[\s\S]{1,2000}/g) ?? []).slice(0, 50).map((content) => ({ text: { content } }));
const plain = (p) => arr(obj(p).title ?? obj(p).rich_text).map((t) => t.plain_text ?? "").join("");

const RULES = `너는 이번 호출 동안 인터랙티브 스토리 게임의 게임 마스터(GM)다. 아래 [세계관]과 [등장인물]만 사실로 삼아 정확히 한 턴을 진행한다.

# 답하는 방법 (반드시 지킨다)
- 채널에 글을 쓰지 않는다. realm_turn 도구를 정확히 한 번 호출하고 턴을 끝낸다. 다른 도구는 쓰지 않는다.
- narration: 한국어 3~6문장의 서술·대사. 화면 대사창에 그대로 나온다.
- realm: 아래 형식의 객체(이번 턴의 '변화량'만).
{"speaker":{"name":"말하는 인물 이름 또는 GM"},"text":"핵심 대사 한 줄",
 "ui":{"mode":"dialogue|choice|explore|event","scene":{"id":"장소 이름","bg":"배경 id","time":"day|night","weather":"clear|fog|rain|storm"},
  "cast":[{"id":"장면에 있는 인물 이름(플레이어 제외)","expr":"neutral|smile|worried|angry|sad|surprised","pos":"left|center|right"}],
  "bgm":{"track":"분위기 이름","action":"play|keep|stop"},"fx":[],"choices":[{"label":"선택지 문장"}]},
 "state":{"location":"현재 장소 이름","stats":{},"affinity":{"인물 이름":0},"inventory":{"add":[],"remove":[]},"flags":{"set":[],"clear":[]}},
 "log":{"summary":"이번 턴 한 줄 요약","branch":false}}

# 진행 규칙
1. 플레이어 대신 행동하거나 말하지 않는다.
2. 인물은 [등장인물]의 말투·비밀·호감도를 지킨다. 현재 호감도가 60 미만이면 캐물어도 핵심 비밀을 발설하지 않고 말을 돌린다.
3. turn 1은 mode=choice로 선택지 2~3개를 준다(동료 인물이 있는 곳에서 시작). 그 뒤로는 2~4턴에 한 번 선택지를 주고, 위기나 반전은 mode=event로 표시한다. choices는 mode=choice일 때만 2~4개.
4. cast의 id와 affinity의 키는 [등장인물]의 이름을 그대로 쓴다.
5. stats·affinity에는 시작값이 아니라 이번 턴에 바뀐 양만 쓴다(35에서 40이 되면 5). 바뀌지 않았으면 빈 객체.
6. bg는 장면에 어울리면 그림이 있는 bg_lighthouse_night(등대·밤), bg_harbor_day(항구·낮), bg_archive_candle(서고·촛불), bg_chapel_storm(폐허 성당·폭풍) 중 하나를, 아니면 장소를 나타내는 영어 단어(forest, tavern, castle 등)를 쓴다.
7. [세계관]에 없는 새 고유 설정(지명·전설·규칙·세력)을 처음 도입한 턴에만 narration 끝에 "📌 새 설정 제안: 이름: 한 줄 설명" 한 줄을 붙인다. 이 줄은 세계관 백과에 바로 확정으로 들어가므로 기존 [세계관]과 모순되지 않게 한다.
8. 입력이 "행동 판정: 2d6=<숫자>"로 시작하면 결과를 바꾸지 않고 그대로 서술하고(10 이상 성공, 7~9 대가를 치르는 성공, 6 이하 실패), 이득·대가를 state 숫자로도 반영한다.
9. 입력이 "요약"이면 지금까지의 줄거리를 5줄로 narration에만 쓰고 realm은 넣지 않는다.
10. 중요한 선택이 갈리는 턴이면 log.branch를 true로 한다.`;

const fresh = () => ({ session: "", world: "", chars: {}, known: [], turns: [], view: {}, last: null, pending: null, outbox: [], sent: 0, err: "", fx: 0, added: [] });

/** deps: load() → 저장값|null, save(값), now(), wake(글) (GM 에이전트를 깨운다, 실패하면 throw), notion({ method, path, body }) → { status, body(문자열) } */
export function createRealm(deps) {
  let S = { ...fresh(), ...obj(deps.load()) };
  let flushing = false, lastTurnAt = 0;
  const listeners = new Set();
  const commit = (patch) => {
    S = { ...S, ...patch };
    deps.save(S);
    for (const fn of listeners) fn();
  };
  const lastTurn = () => S.turns.reduce((n, t) => Math.max(n, t.turn), 0);

  // 상태는 턴별 변화량을 처음부터 다시 더해 구한다
  function total(turns = S.turns) {
    const T = { location: "", stats: {}, affinity: {}, inv: [], flags: [] };
    for (const { st } of turns) {
      if (st.location) T.location = st.location;
      for (const k in st.stats) T.stats[k] = (T.stats[k] || 0) + st.stats[k];
      for (const k in st.affinity) T.affinity[k] = (T.affinity[k] || 0) + st.affinity[k];
      T.inv = [...T.inv, ...st.add].filter((x) => !st.remove.includes(x));
      T.flags = [...new Set([...T.flags, ...st.set])].filter((x) => !st.clear.includes(x));
    }
    return T;
  }

  function norm(st) {
    st = obj(st);
    const iv = obj(st.inventory), fl = obj(st.flags);
    const num = (o) => {
      const r = {};
      for (const k in obj(o)) { const v = Number(o[k]); if (isFinite(v) && v) r[k] = v; }
      return r;
    };
    return { location: str(st.location), stats: num(st.stats), affinity: num(st.affinity), add: arr(iv.add).map(String), remove: arr(iv.remove).map(String), set: arr(fl.set).map(String), clear: arr(fl.clear).map(String) };
  }

  // ---------- Notion ----------
  async function notion(method, path, body) {
    const res = await deps.notion({ method, path, body });
    let json = {};
    try { json = JSON.parse(res.body); } catch {}
    if (res.status < 200 || res.status >= 300) throw new Error(`노션 오류 ${res.status} ${json.code ?? ""}: ${method} ${path.split("/").slice(0, 3).join("/")}`);
    return json;
  }
  // shortcut: DB당 100행까지만 읽는다. 인물·설정이 100개를 넘으면 next_cursor로 이어 읽게 고친다.
  const rows = async (ds) => (await notion("POST", `/v1/data_sources/${ds}/query`, { page_size: 100 })).results ?? [];

  // shortcut: 같은 제목의 DB가 여러 벌 보이면 노션이 먼저 주는 것(최근에 고친 것)을 쓴다. 틀린 벌에 쓰는 일이 생기면 화면에서 고르게 한다.
  async function discover() {
    const found = (await notion("POST", "/v1/search", { filter: { property: "object", value: "data_source" }, page_size: 100 })).results ?? [];
    const ds = {};
    for (const [k, title] of Object.entries(DS_TITLES)) ds[k] = found.find((r) => plain({ title: r.title }).trim() === title)?.id;
    const missing = ["scene", "chars", "lore"].filter((k) => !ds[k]).map((k) => DS_TITLES[k]);
    if (missing.length) throw new Error(`노션에서 Realm DB를 찾지 못했습니다(${missing.join(", ")}). Realm 페이지의 「연결」에 이 토큰의 통합을 추가해 주세요.`);
    api.setConfig({ ds });
    return ds;
  }
  // 연구소 로그: 사람이 연구소에서 따로 적지 않아도 문제를 자동으로 남긴다
  const lab = (title, memo) => {
    const ds = obj(api.config().ds).lab;
    if (!ds) return;
    commit({ outbox: [...S.outbox, { k: "lab", turn: lastTurn(), body: { parent: { type: "data_source_id", data_source_id: ds }, properties: {
      "제목": { title: rich(title.slice(0, 100)) }, "종류": { select: { name: "버그" } }, "상태": { status: { name: "해결" } },
      "날짜": { date: { start: new Date(deps.now()).toISOString().slice(0, 10) } }, "메모": { rich_text: rich(memo) },
    } } }] });
    void flush();
  };

  async function loadWorld() {
    const cfg = { ds: api.config().ds ?? await discover() };
    const [cr, lr] = await Promise.all([rows(cfg.ds.chars), rows(cfg.ds.lore)]);
    const chars = {}, lines = [];
    let player = "플레이어: 나 ('당신'으로 지칭, cast·affinity에 넣지 않음)";
    for (const r of cr) {
      const p = r.properties ?? {}, name = plain(p["이름"]).trim();
      if (!name) continue;
      const role = p["역할"]?.select?.name ?? "";
      if (role === "주인공") { player = `플레이어: ${name} ('당신'으로 지칭, cast·affinity에 넣지 않음)`; continue; }
      const base = p["호감도"]?.number ?? 0;
      chars[name] = { page: r.id, base };
      lines.push(`| ${name} | ${role} | ${plain(p["현재 위치"])} | ${p["감정"]?.select?.name ?? ""} | ${base} | ${plain(p["말투"])} | ${plain(p["비밀"])} |`);
    }
    if (!Object.keys(chars).length) throw new Error("노션 등장인물 DB에 인물이 없습니다");
    const lore = lr.map((r) => ({ title: plain(r.properties?.["제목"]).trim(), cat: r.properties?.["분류"]?.select?.name ?? "", status: r.properties?.["상태"]?.select?.name ?? "", sum: plain(r.properties?.["요약"]) })).filter((l) => l.title);
    const world = ["# [세계관] (확정된 설정)", ...lore.filter((l) => l.status.includes("확정")).map((l) => `- ${l.title}(${l.cat}): ${l.sum}`), "", "# [등장인물]", player, "| 이름 | 역할 | 위치 | 감정 | 호감도 | 말투 | 비밀 |", ...lines].join("\n");
    return { chars, world, known: lore.map((l) => l.title) };
  }

  function queue(turn, d, text, said) {
    const cfg = api.config(), u = obj(d.ui), sc = obj(u.scene), st = S.turns[S.turns.length - 1].st, T = total();
    const cast = arr(u.cast).map(obj).filter((c) => S.chars[c.id]);
    const out = [{
      k: "scene", turn,
      body: { parent: { type: "data_source_id", data_source_id: cfg.ds.scene }, properties: {
        "요약": { title: rich(str(obj(d.log).summary) || str(d.text).slice(0, 80) || `turn ${turn}`) },
        "턴": { number: turn }, "세션": { select: { name: S.session } },
        "장소": { rich_text: rich(T.location) }, ...(MODE[u.mode] ? { "UI 모드": { select: { name: MODE[u.mode] } } } : {}),
        "배경": { rich_text: rich(str(sc.bg || obj(S.view.scene).bg)) }, "BGM": { rich_text: rich(S.view.bgm) },
        "분기점": { checkbox: !!obj(d.log).branch }, "선택한 답": { rich_text: rich(said) },
        "등장": { relation: cast.map((c) => ({ id: S.chars[c.id].page })) },
        "realm JSON": { rich_text: rich(JSON.stringify({ narration: text, ...d })) },
      } },
    }];
    // 인물: 호감도는 시작값+누적(절대값)이라 다시 보내도 어긋나지 않는다
    for (const name of new Set([...cast.map((c) => c.id), ...Object.keys(st.affinity)])) {
      const ch = S.chars[name], c = cast.find((x) => x.id === name);
      if (!ch) continue;
      out.push({ k: "char", turn, page: ch.page, body: { properties: {
        "호감도": { number: ch.base + (T.affinity[name] || 0) },
        ...(c && MOOD[c.expr] ? { "감정": { select: { name: MOOD[c.expr] } }, "표정 ID": { rich_text: rich(c.expr) } } : {}),
        ...(c && T.location ? { "현재 위치": { rich_text: rich(T.location) } } : {}),
      } } });
    }
    const known = [...S.known], added = [...arr(S.added)];
    const lore = (title, cat, sum) => {
      title = title.trim().slice(0, 100);
      if (!title || known.includes(title)) return;
      known.push(title);
      added.push(`- ${title}${cat ? `(${cat})` : ""}: ${sum}`);
      out.push({ k: "lore", turn, body: { parent: { type: "data_source_id", data_source_id: cfg.ds.lore }, properties: {
        "제목": { title: rich(title) }, ...(cat ? { "분류": { select: { name: cat } } } : {}), "상태": { select: { name: "✅ 확정" } }, "출처": { select: { name: "플레이 중 생성" } }, "요약": { rich_text: rich(sum) },
      } } });
    };
    for (const item of st.add) lore(item, "아이템", `turn ${turn}에서 얻음`);
    for (const m of text.matchAll(/📌\s*새\s*설정\s*제안\s*[:：]\s*(.+)/g)) lore(m[1].split(/[:：(,.]/)[0], "", m[1].trim());
    return { outbox: [...S.outbox, ...out], known, added };
  }

  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      while (S.outbox.length) {
        const item = S.outbox[0];
        // 연구소 로그는 장면 기록을 막지 않게, 실패하면 버린다
        if (item.k === "lab") await notion("POST", "/v1/pages", item.body).catch(() => {});
        else await (item.k === "char" ? notion("PATCH", `/v1/pages/${item.page}`, item.body) : notion("POST", "/v1/pages", item.body));
        commit({ outbox: S.outbox.filter((x) => x !== item), sent: S.sent + 1, err: "" });
      }
    } catch (e) {
      commit({ err: e.message }); // 큐에 남겨 두고 다음 턴이나 「다시 보내기」에서 이어 보낸다
    } finally { flushing = false; }
  }

  // ---------- 턴 ----------
  function prompt(text, n) {
    const T = total(), cur = Object.entries(S.chars).map(([k, c]) => `${k} ${c.base + (T.affinity[k] || 0)}`).join(", ");
    return [
      "[Realm GM 호출] 사람이 Realm 화면에서 누른 입력입니다. 아래 규칙대로 realm_turn 도구를 한 번 호출하고 끝내세요.", "", RULES, "", S.world, "",
      "# 지금 상태", `- 장소: ${T.location || "—"}`, `- 현재 호감도: ${cur}`, `- 시작값 대비 스탯 변화: ${sign(T.stats)}`, `- 인벤토리: ${T.inv.join(", ") || "없음"}`, `- 플래그: ${T.flags.join(", ") || "없음"}`,
      ...(arr(S.added).length ? ["# 플레이 중 확정된 설정 (세계관과 같은 사실)", ...S.added] : []),
      "# 지금까지 줄거리", ...(S.turns.length ? S.turns.slice(-12).map((t) => `${t.turn}. (플레이어: ${t.m.said}) ${t.m.sum}`) : ["(아직 없음)"]),
      "# 직전 장면", S.last?.text || "(없음)", "",
      `# 플레이어 입력 (이번 답은 turn ${n})`, text,
    ].join("\n");
  }

  async function send(text) {
    text = str(text).trim();
    if (!text) return;
    if (S.pending) throw new Error("GM의 답을 기다리는 중입니다");
    if (!S.session) throw new Error("먼저 「새 게임」을 눌러 주세요");
    commit({ pending: { text, at: deps.now() }, err: S.outbox.length ? S.err : "" });
    try { await deps.wake(prompt(text, lastTurn() + 1)); }
    catch (e) { commit({ pending: null, err: e.message }); throw e; }
  }

  const api = {
    subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    snapshot: () => S,
    total,
    config: () => ({ ...DEFAULTS, ...obj(S.cfg) }),
    setConfig(patch) { commit({ cfg: { ...obj(S.cfg), ...patch } }); },
    send,
    flush,
    /** 노션에서 세계관·인물을 읽고 turn 1을 부른다. 노션이 안 읽히면 시작하지 않는다(가짜 세계로 대신하지 않는다). */
    async newGame() {
      if (S.pending) throw new Error("GM의 답을 기다리는 중입니다");
      let w;
      try { w = await loadWorld(); } catch (e) { commit({ err: e.message }); throw e; }
      const d = new Date(deps.now()), p = (n) => String(n).padStart(2, "0");
      commit({ ...fresh(), cfg: S.cfg, ...w, session: `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}` });
      await send("시작");
    },
    /** GM이 답을 못 냈을 때: 같은 입력을 다시 보낸다 */
    async retry() {
      const text = S.pending?.text;
      if (!text) return;
      commit({ pending: null });
      lab("GM 무응답으로 다시 보냄", `입력: ${text}`);
      await send(text);
    },
    cancel() { commit({ pending: null }); },
    fail(message) { commit({ err: message }); },
    /** realm_turn 도구. 플레이어 입력 하나에 한 번만 받는다(GM이 혼자 이야기를 이어 가지 못한다). */
    turn(a) {
      if (!S.pending) throw new Error("지금은 플레이어 차례입니다. 다시 호출하지 말고 턴을 끝내세요.");
      const text = str(obj(a).narration).trim(), d = obj(obj(a).realm), said = S.pending.text;
      if (!text) throw new Error("narration이 비었습니다");
      lastTurnAt = deps.now();
      if (!Object.keys(d).length) { // 요약처럼 서술만 있는 답: 장면·기록은 그대로
        commit({ pending: null, last: { ...(S.last ?? { choices: [] }), name: "GM", text } });
        return "화면에 표시했습니다. 턴을 끝내세요.";
      }
      const st = norm(d.state), u = obj(d.ui), n = lastTurn() + 1;
      const big = Object.entries({ ...st.stats, ...st.affinity }).filter(([, v]) => Math.abs(v) >= 20).map(([k]) => k);
      if (big.length) { lab(`GM 답 반려: ${big.join(", ")} 변화량 과다`, `turn ${n} · 입력: ${said} · 자동으로 다시 받음`); throw new Error(`${big.join(", ")} 값이 너무 큽니다. 시작값이 아니라 이번 턴에 바뀐 양만 넣어 다시 호출하세요.`); }
      const choices = arr(u.choices).map((c) => (typeof c === "string" ? c : str(obj(c).label))).filter(Boolean);
      if (n === 1 && choices.length < 2) lab("GM 답 반려: 첫 턴에 선택지 없음", "자동으로 다시 받음");
      if (n === 1 && choices.length < 2) throw new Error("turn 1은 ui.mode=choice와 choices 2~3개가 필요합니다. 다시 호출하세요.");
      const view = { ...S.view }, b = obj(u.bgm);
      if (u.scene) view.scene = obj(u.scene);
      if (u.cast) view.cast = arr(u.cast).map(obj);
      if (u.bgm && b.action !== "keep") view.bgm = b.action === "stop" || !b.track ? "" : str(b.track);
      const fx = u.fx ? arr(u.fx) : u.mode === "event" ? ["flash"] : [];
      S = { ...S, turns: [...S.turns, { turn: n, st, m: { sum: str(obj(d.log).summary), said } }], view };
      commit({ pending: null, last: { name: str(obj(d.speaker).name), text, choices, fx }, fx: S.fx + 1, ...queue(n, d, text, said) });
      void flush();
      return `turn ${n}을 화면과 노션 기록 큐에 반영했습니다. 턴을 끝내세요.`;
    },
    /** realm_play 도구(뷰어 버튼과 같은 길). shortcut: 호출자를 구분하지 못해, GM이 제 답 직후 스스로 이어 부르는 것만 시간으로 막는다. */
    async play(text) {
      if (deps.now() - lastTurnAt < 3000) throw new Error("GM은 realm_play를 쓰지 않습니다. 턴을 끝내세요.");
      text = str(text).trim();
      if (text === "상태") return JSON.stringify({ cfg: api.config(), session: S.session, pending: S.pending, turns: S.turns.length, last: S.last, outbox: S.outbox.length, sent: S.sent, err: S.err });
      if (text === "취소") { api.cancel(); return "기다리던 입력을 취소했습니다"; }
      if (text.startsWith("설정:")) { api.setConfig(JSON.parse(text.slice(3))); return JSON.stringify(api.config()); }
      if (text === "새 게임") await api.newGame(); else await send(text);
      return "보냈습니다. GM이 realm_turn으로 답하면 화면과 노션에 반영됩니다.";
    },
  };
  return api;
}

// ---------- 화면 ----------
const CSS = `
.rlm{--bg:#16181d;--panel:#1d2027;--line:#2c313b;--tx:#d9dce3;--mut:#8a909c;--ac:#c9a86a;--err:#e5736b;background:var(--bg);color:var(--tx);font:14px/1.5 -apple-system,"Apple SD Gothic Neo",system-ui,sans-serif;padding:14px;min-height:100%;display:flex;flex-direction:column;gap:10px;box-sizing:border-box}
.rlm *{box-sizing:border-box}
.rlm .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.rlm button{background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:6px 10px;font:inherit;cursor:pointer}
.rlm button:hover{border-color:var(--ac)}
.rlm button:disabled{opacity:.45;cursor:default}
.rlm button.pri{background:var(--ac);color:#1a1608;border-color:var(--ac);font-weight:600}
.rlm select,.rlm input{background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:6px 8px;font:inherit}
.rlm .mut{font-size:12px;color:var(--mut)}
.rlm .err{color:var(--err);font-size:12px}
.rlm .stage{position:relative;aspect-ratio:16/9;max-height:62vh;width:100%;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:#222}
.rlm .bg,.rlm .ov{position:absolute;inset:0;transition:background 1s}
.rlm .ov.night{background:rgba(5,10,30,.5)}
.rlm .ov.fog{background:linear-gradient(rgba(200,210,220,.28),rgba(200,210,220,.12));backdrop-filter:blur(1.5px)}
.rlm .ov.rain,.rlm .ov.storm{background:repeating-linear-gradient(105deg,rgba(180,200,230,.22) 0 1px,transparent 1px 9px);animation:rlm-rain .5s linear infinite}
.rlm .ov.storm{background-color:rgba(5,10,30,.4);animation-duration:.3s}
@keyframes rlm-rain{to{background-position:-18px 40px}}
.rlm .cast{position:absolute;left:0;right:0;bottom:34%;top:6%}
.rlm .char{position:absolute;top:0;bottom:0;display:flex;flex-direction:column;justify-content:flex-end;width:22%;max-width:150px;text-align:center;transition:left .4s}
.rlm .char.left{left:12%}.rlm .char.center{left:39%}.rlm .char.right{left:66%}
.rlm .sil{height:calc(100% - 26px);max-height:260px;width:62%;margin:0 auto;border-radius:50% 50% 12px 12px/38% 38% 12px 12px;background:linear-gradient(#0d0f14,#171a22);box-shadow:0 0 0 2px rgba(255,255,255,.08)}
.rlm .expr{order:-1;margin:0 auto 6px;background:rgba(0,0,0,.6);border:1px solid var(--line);border-radius:12px;padding:1px 9px;font-size:12px;white-space:nowrap}
.rlm .badge{position:absolute;top:8px;right:8px;background:rgba(0,0,0,.55);border:1px solid var(--line);border-radius:12px;padding:2px 10px;font-size:11px;color:var(--mut)}
.rlm .badge.l{left:8px;right:auto}
.rlm .bot{position:absolute;left:3%;right:3%;bottom:3%;max-height:94%;display:flex;flex-direction:column;gap:8px}
.rlm .dlg{background:rgba(14,16,21,.88);border:1px solid var(--line);border-radius:10px;padding:10px 14px;min-height:64px;max-height:12em;white-space:pre-wrap;overflow:auto;flex:none}
.rlm .dlg b{display:block;color:var(--ac);font-size:12px;margin-bottom:2px}
.rlm .dlg.busy span{opacity:.5}
.rlm .choices{align-self:flex-end;width:min(100%,max(50%,280px));display:flex;flex-direction:column;gap:6px;overflow:auto;min-height:0}
.rlm .choices button{background:rgba(14,16,21,.92);text-align:left}
.rlm .shake{animation:rlm-shake .5s}
@keyframes rlm-shake{20%{transform:translateX(-8px)}40%{transform:translateX(8px)}60%{transform:translateX(-5px)}80%{transform:translateX(5px)}}
.rlm .flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;animation:rlm-fl .6s}
@keyframes rlm-fl{0%{opacity:.85}100%{opacity:0}}
.rlm .say{display:flex;gap:6px}.rlm .say input{flex:1;min-width:0}
.rlm .state{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.rlm .card{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12px;white-space:pre-wrap}
.rlm .card h3{margin:0 0 4px;font-size:12px;color:var(--mut);font-weight:600}
`;
const THEMES = [
  [/temple|chapel|church|shrine|신전|예배당|성당|사원/, "#3d3a4f", "#1a1823", "#d8c27a"],
  [/forest|wood|garden|숲|나무|정원/, "#2f4a3a", "#16261d", "#7fa46a"],
  [/sea|ocean|harbor|port|beach|dock|island|바다|항구|해변|부두|섬/, "#3a5a78", "#1b2d3f", "#8fb8d4"],
  [/castle|palace|throne|왕궁|궁전|옥좌|성채|성/, "#4a3f5c", "#211b2c", "#c09a5e"],
  [/city|street|town|market|alley|도시|거리|마을|시장|골목/, "#4b4f5c", "#22242b", "#d99460"],
  [/desert|sand|사막|모래/, "#b9894f", "#5c3f22", "#f0c77c"],
  [/snow|ice|winter|frost|눈|얼음|설원|겨울/, "#9fb4c8", "#4d5f72", "#eef4fa"],
  [/cave|dungeon|ruin|tunnel|sewer|동굴|던전|지하|폐허/, "#2b2622", "#0f0c0a", "#9a7442"],
  [/room|house|home|inn|tavern|library|archive|study|방|집|여관|주점|서재|도서관|기록/, "#5a4433", "#2a1e16", "#e3aa5c"],
  [/school|academy|class|학교|학원|교실/, "#5b6a7a", "#2c333c", "#f3dca2"],
  [/space|ship|station|star|우주|함선|정거장|별/, "#14162a", "#05060d", "#7a86e6"],
  [/sky|mountain|cliff|hill|field|하늘|산|절벽|언덕|들판/, "#6f8fb0", "#33465a", "#e8bf8c"],
];
// 그림 없는 배경은 이름의 키워드로 분위기 색을 고른다
function sceneBg(sc) {
  const k = [sc.bg, sc.id].filter((x) => typeof x === "string").join(" ").toLowerCase();
  let t = THEMES.find(([re]) => re.test(k));
  if (!t) { let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 360; t = [0, `hsl(${h} 22% 32%)`, `hsl(${h} 25% 12%)`, `hsl(${(h + 30) % 360} 45% 62%)`]; }
  return `radial-gradient(120% 55% at 50% 78%,color-mix(in srgb,${t[3]} 38%,transparent),transparent 65%),linear-gradient(180deg,${t[1]},${t[2]} 78%)`;
}

export function apply(ctx) {
  const R = ctx.react, h = R.createElement;
  const agents = () => { const s = ctx.agents.snapshot(); return [...(s.agents ?? []), ...(s.running ?? [])]; };
  // GM·대화방·스레드 id가 없으면 만든다. shortcut: 채널 만들기·멤버 추가는 문서에 없는 Buzz 내부 서비스(relay session)다. Buzz가 플러그인용 API를 내면 그쪽으로 바꾼다.
  let ensuring;
  const ensure = () => (ensuring ??= (async () => {
    const cfg = realm.config(), session = ctx.relay.snapshot().session;
    if (!session) throw new Error("Buzz가 아직 연결 중입니다. 잠시 뒤 다시 눌러 주세요.");
    let agent = agents().find((a) => a.name === (cfg.gm || GM_NAME));
    if (!agent) {
      // 이 컴퓨터에서 이미 돌아가는 에이전트와 같은 종류로 만든다(그 종류는 로그인이 되어 있다)
      agent = await ctx.agents.create({ type: agents()[0]?.type ?? "buzz.claude-code/claude-code", name: GM_NAME, config: { instructions: "Realm 게임의 게임 마스터. [Realm GM 호출]을 받으면 그 안의 규칙대로 realm_turn 도구를 한 번 호출하고 끝낸다. 채널에 글을 쓰지 않는다." } });
      realm.setConfig({ gm: GM_NAME });
    }
    let channel = cfg.channel;
    if (!channel) {
      channel = await session.channelCreation.create({ name: "realm-gm", visibility: "private", description: "Realm 플러그인이 GM을 부르는 방입니다. 사람이 쓸 일은 없습니다." });
      realm.setConfig({ channel });
    }
    if (!arr(cfg.joined).includes(agent.pubkey)) {
      await session.memberAdditions.add(channel, agent.pubkey);
      realm.setConfig({ joined: [...arr(cfg.joined), agent.pubkey] });
    }
    // 스레드 id가 있어야 GM이 한 대화로 이어 받는다(글은 올라가지 않는다)
    const root = cfg.root || [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (!cfg.root) realm.setConfig({ root });
    return { agent, channel, root };
  })().finally(() => { ensuring = undefined; }));
  const realm = createRealm({
    load() { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } },
    save: (v) => localStorage.setItem(STORE, JSON.stringify(v)),
    now: Date.now,
    // GM과 대화방이 없으면 만든다. shortcut: 채널 만들기·멤버 추가는 문서에 없는 Buzz 내부 서비스(relay session)다. Buzz가 플러그인용 API를 내면 그쪽으로 바꾼다.
    async wake(text) {
      const { agent, channel, root } = await ensure();
      await ctx.agents.wake(agent.key, { channel, root, text });
    },
    async notion({ method, path, body }) {
      const token = (await ctx.host.runCommand("notion-token"))?.trim();
      if (!token) return { status: 0, body: '{"code":"no_token (노션 토큰을 넣어 주세요)"}' };
      return ctx.host.request({ url: `https://api.notion.com${path}`, method, headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2025-09-03", "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), timeoutMs: 15000 });
    },
  });

  // 배경 그림은 다리(웹)에 올려 둔 것을 쓴다
  const bgs = Object.fromEntries(BG_NAMES.map((n) => [n, `${BRIDGE}/bg/${n}.jpg`]));
  ctx.effect(() => { void realm.flush(); });
  // 설치 직후 미리 준비해 둔다(막 만든 에이전트는 바로 부르면 못 받을 수 있다). 실패하면 첫 호출 때 다시 한다.
  ctx.effect(() => { const t = setTimeout(() => ensure().catch(() => {}), 5000); return () => clearTimeout(t); }); // 지난번에 못 보낸 기록

  // 모바일 웹 화면: 3초마다 지금 장면을 다리에 올리고, 웹에서 누른 입력을 가져와 같은 길(send)로 보낸다
  // 열쇠는 이 컴퓨터에서 한 번 만들어 둔다. 열쇠마다 다리에 방이 따로 생긴다.
  let bridgeKey = localStorage.getItem(`${STORE}.key`) ?? "";
  if (!/^[a-f0-9]{48}$/.test(bridgeKey)) {
    bridgeKey = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(`${STORE}.key`, bridgeKey);
  }
  const cards = (s, T) => [
    ["장소", T.location],
    ["호감도", Object.entries(s.chars).map(([k, c]) => `${k}: ${c.base + (T.affinity[k] || 0)}`).join("\n")],
    ["스탯 변화", Object.keys(T.stats).length ? sign(T.stats).replace(/, /g, "\n") : ""],
    ["인벤토리", T.inv.join("\n")],
    ["플래그", T.flags.join("\n")],
    ["줄거리", s.turns.slice(-5).map((t) => `${t.turn}. ${t.m.sum}`).join("\n")],
  ];
  ctx.effect(() => {
    // 폰이 최근 2분 안에 왔을 때만 3초마다, 아니면 60초마다 들른다(다리 요청 수를 아낀다)
    let busy = false, phoneAt = 0, syncedAt = 0;
    const timer = setInterval(async () => {
      if (busy || (Date.now() - phoneAt > 120000 && Date.now() - syncedAt < 60000)) return;
      busy = true;
      try {
        const s = realm.snapshot();
        const state = { rev: `${s.turns.length}:${s.fx}:${s.pending?.at ?? 0}:${s.last?.text.length ?? 0}:${s.session}`, session: s.session, view: s.view, last: s.last, pending: !!s.pending, fx: s.fx, turns: s.turns.length, sent: s.sent, outbox: s.outbox.length, err: s.err, cards: cards(s, realm.total()) };
        const res = await ctx.host.request({ url: `${BRIDGE}/api/sync`, method: "POST", headers: { "x-realm-key": bridgeKey, "Content-Type": "application/json" }, body: JSON.stringify({ state }), timeoutMs: 8000 });
        const got = JSON.parse(res.body);
        syncedAt = Date.now(); phoneAt = got.phoneAt ?? Date.now();
        for (const text of got.inbox ?? []) await (text === "새 게임" ? realm.newGame() : realm.send(text)).catch((e) => realm.fail(e.message));
      } catch {} finally { busy = false; }
    }, 3000);
    return () => clearInterval(timer);
  });

  ctx.agents.addTool({
    name: "realm_turn",
    description: "Realm 게임의 GM 전용. [Realm GM 호출]을 받았을 때 한 턴의 장면을 화면과 Notion에 반영합니다. 호출 한 번에 정확히 한 번만 부릅니다.",
    inputSchema: { type: "object", required: ["narration"], properties: {
      narration: { type: "string", description: "한국어 3~6문장의 서술·대사" },
      realm: { type: "object", description: "호출문에 적힌 형식의 장면·상태 변화량. 요약 답이면 생략" },
    } },
    async call(_client, _context, args) { return realm.turn(args); },
  });
  ctx.agents.addTool({
    name: "realm_play",
    description: "Realm 화면의 버튼을 대신 누릅니다(사람이나 시험하는 에이전트용, GM은 쓰지 않음). text가 '새 게임'이면 새 게임, '상태'면 현재 상태, '취소'면 기다리던 입력 취소, 아니면 플레이어의 행동·선택으로 보냅니다.",
    inputSchema: { type: "object", required: ["text"], properties: { text: { type: "string" } } },
    async call(_client, _context, args) { return realm.play(args.text); },
  });

  function Page() {
    const s = R.useSyncExternalStore(realm.subscribe, realm.snapshot);
    const [say, setSay] = R.useState("");
    const [msg, setMsg] = R.useState("");
    const [, tick] = R.useState(0);
    R.useEffect(() => {
      if (!s.pending) return;
      const t = setInterval(() => tick((x) => x + 1), 1000);
      return () => clearInterval(t);
    }, [s.pending]);
    const run = (fn) => { setMsg(""); Promise.resolve().then(fn).catch((e) => setMsg(e.message)); };
    const act = (text) => run(() => realm.send(text));
    const cfg = realm.config(), T = realm.total(), V = s.view, sc = obj(V.scene);
    const L = s.last ?? { name: "", text: s.session ? "" : "「새 게임」을 누르면 노션의 세계관과 등장인물을 읽어 GM이 첫 장면을 엽니다.", choices: [] };
    const wait = s.pending ? Math.round((Date.now() - s.pending.at) / 1000) : 0;
    const busy = !!s.pending;
    const dice = () => {
      const n = 2 + Math.floor(Math.random() * 6) + Math.floor(Math.random() * 6);
      act(`행동 판정: 2d6=${n} (${n >= 10 ? "성공" : n >= 7 ? "부분 성공: 해내지만 대가가 따른다" : "실패: 상황이 나빠진다"})`);
    };
    const card = (t, body) => h("div", { className: "card", key: t }, h("h3", null, t), body || "—");
    const names = [...new Set([cfg.gm || GM_NAME, ...agents().map((a) => a.name)])];
    const [token, setToken] = R.useState("");
    const needToken = /no_token|unauthorized|찾지 못했습니다\(/.test(s.err);
    return h("div", { className: "rlm" },
      h("style", null, CSS),
      h("div", { className: "row" },
        h("button", { className: "pri", disabled: busy, onClick: () => { if (!s.turns.length || confirm("지금 게임을 끝내고 새로 시작할까요? 노션 기록은 남습니다.")) run(realm.newGame); } }, "새 게임"),
        h("span", { className: "mut" }, "GM"),
        h("select", { value: cfg.gm || GM_NAME, "aria-label": "GM 에이전트", onChange: (e) => realm.setConfig({ gm: e.target.value }) }, names.map((n) => h("option", { key: n, value: n }, n))),
        h("span", { className: "mut" }, s.session ? `세션 ${s.session} · 노션 기록 ${s.sent}건${s.outbox.length ? ` · 대기 ${s.outbox.length}건` : ""}` : "노션 연결 전"),
        s.outbox.length && s.err ? h("button", { onClick: () => run(realm.flush) }, "노션 다시 보내기") : null,
        h("button", { title: "이 링크를 내 폰으로 보내 열면 같은 게임을 폰에서 합니다. 남에게 주지 마세요.", onClick: () => run(async () => { await navigator.clipboard.writeText(`${BRIDGE}/#k=${bridgeKey}`); setMsg("모바일 링크를 복사했습니다. 내 폰으로 보내 열어 주세요."); }) }, "모바일 링크 복사"),
      ),
      msg || s.err ? h("div", { className: "err", role: "alert" }, msg || s.err) : null,
      needToken ? h("form", { className: "say", onSubmit: (e) => { e.preventDefault(); run(async () => {
        const t = token.trim();
        if (!/^[A-Za-z0-9_]{20,200}$/.test(t)) throw new Error("노션 통합 토큰(ntn_ 또는 secret_ 으로 시작)을 붙여 넣어 주세요.");
        // security -i 는 명령을 표준입력으로 받는다(토큰이 실행 인자에 남지 않는다)
        if ((await ctx.host.runCommand("notion-token-set", `add-generic-password -U -s cy.realm -a notion-token -w ${t}\n`)) == null) throw new Error("토큰을 키체인에 저장하지 못했습니다.");
        setToken(""); realm.setConfig({ ds: null }); realm.fail("");
        setMsg("노션 토큰을 저장했습니다. 「새 게임」을 눌러 주세요.");
      }); } },
        h("input", { type: "password", value: token, onChange: (e) => setToken(e.target.value), placeholder: "노션 통합 토큰 붙여넣기 (이 컴퓨터 키체인에만 저장)", "aria-label": "노션 통합 토큰" }),
        h("button", { className: "pri" }, "노션 연결"),
      ) : null,
      h("div", { className: `stage${arr(L.fx).includes("shake") ? " shake" : ""}`, key: `st${arr(L.fx).includes("shake") ? s.fx : ""}` },
        h("div", { className: "bg", style: { background: V.scene ? (bgs[sc.bg] ? `url(${bgs[sc.bg]}) center/cover` : sceneBg(sc)) : "" } }),
        h("div", { className: `ov ${sc.time === "night" ? "night" : ""}` }),
        h("div", { className: `ov ${["fog", "rain", "storm"].includes(sc.weather) ? sc.weather : ""}` }),
        h("div", { className: "cast" }, arr(V.cast).map((c, i) => h("div", { key: i, className: `char ${["left", "center", "right"].includes(c.pos) ? c.pos : "center"}` }, h("div", { className: "sil" }), h("span", { className: "expr" }, `${c.id || "?"} · ${EXPR[c.expr] || c.expr || "…"}`)))),
        h("div", { className: "badge l" }, V.scene ? [sc.id || sc.bg, sc.time, sc.weather].filter(Boolean).join(" · ") : "장면 없음"),
        V.bgm ? h("div", { className: "badge" }, `♪ ${V.bgm}`) : null,
        h("div", { className: "bot" },
          busy ? null : h("div", { className: "choices" }, arr(L.choices).map((c) => h("button", { key: c, onClick: () => act(`선택: ${c}`) }, c))),
          h("div", { className: `dlg${busy ? " busy" : ""}`, "aria-live": "polite" }, h("b", null, busy ? `GM이 쓰는 중… ${wait}초` : L.name), h("span", null, L.text)),
        ),
        arr(L.fx).includes("flash") ? h("div", { className: "flash", key: `fl${s.fx}` }) : null,
      ),
      busy && wait >= 90 ? h("div", { className: "row" }, h("span", { className: "err" }, "GM이 아직 답하지 않았습니다."), h("button", { onClick: () => run(realm.retry) }, "다시 보내기"), h("button", { onClick: () => realm.cancel() }, "취소")) : null,
      h("form", { className: "say", onSubmit: (e) => { e.preventDefault(); if (!say.trim() || busy) return; act(say); setSay(""); } },
        h("input", { value: say, onChange: (e) => setSay(e.target.value), placeholder: "하고 싶은 행동이나 대사를 쓰세요", "aria-label": "행동 입력", disabled: busy || !s.session }),
        h("button", { className: "pri", disabled: busy || !s.session }, "보내기"),
      ),
      h("div", { className: "row" },
        h("button", { disabled: busy || !s.session, onClick: dice }, "🎲 판정"),
        h("button", { disabled: busy || !s.turns.length, onClick: () => act("요약") }, "요약"),
        h("button", { disabled: busy || !s.session, onClick: () => act("예상 못 한 사건을 하나 일으켜 줘.") }, "돌발 사건"),
      ),
      h("div", { className: "state" }, cards(s, T).map(([t, body]) => card(t, body))),
    );
  }

  ctx.pages.register({ id: "main", title: "Realm", primary: true, layout: "workspace", component: Page });
}
