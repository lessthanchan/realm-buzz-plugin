// node test.mjs : 턴 흐름·루프 방지·노션 큐를 가짜 노션으로 확인한다
import assert from "node:assert/strict";
import { createRealm } from "./plugin.js";
const DS = { scene: "ds-scene", chars: "ds-chars", lore: "ds-lore", lab: "ds-lab" };
const found = Object.entries({ scene: "씬 로그", chars: "등장인물", lore: "세계관 백과", lab: "연구소 로그" }).map(([k, t]) => ({ id: DS[k], title: [{ plain_text: t }] }));

const calls = [], wakes = [];
let fail = false, saved = null, t = 1e12;
const page = (props) => ({ id: "p-" + props.n, properties: props });
const rt = (s) => ({ rich_text: [{ plain_text: s }] });
const chars = [
  page({ n: "iro", "이름": { title: [{ plain_text: "이로" }] }, "역할": { select: { name: "동료" } }, "호감도": { number: 35 }, "현재 위치": rt("등대"), "말투": rt("조용"), "비밀": rt("비밀") }),
  page({ n: "me", "이름": { title: [{ plain_text: "나" }] }, "역할": { select: { name: "주인공" } } }),
];
const lore = [page({ n: "l1", "제목": { title: [{ plain_text: "등불 의식" }] }, "분류": { select: { name: "규칙" } }, "상태": { select: { name: "✅ 확정" } }, "요약": rt("밤마다 등불") }),
  page({ n: "l2", "제목": { title: [{ plain_text: "초안 설정" }] }, "상태": { select: { name: "💡 초안" } }, "요약": rt("x") })];
const realm = createRealm({
  load: () => saved, save: (v) => { saved = JSON.parse(JSON.stringify(v)); }, now: () => t,
  wake: async (text) => { wakes.push(text); },
  notion: async (c) => {
    calls.push(c);
    if (fail) return { status: 502, body: "{}" };
    if (c.path === "/v1/search") return { status: 200, body: JSON.stringify({ results: found }) };
    if (c.path.includes(DS.chars)) return { status: 200, body: JSON.stringify({ results: chars }) };
    if (c.path.includes("/query")) return { status: 200, body: JSON.stringify({ results: lore }) };
    return { status: 200, body: "{}" };
  },
});
const settle = () => new Promise((r) => setTimeout(r, 20));
const T1 = { narration: "안개가 짙다. 이로가 등불을 본다.", realm: { speaker: { name: "이로" }, text: "올려야 해요.", ui: { mode: "choice", scene: { id: "등대", bg: "bg_lighthouse_night", time: "night", weather: "fog" }, cast: [{ id: "이로", expr: "worried", pos: "center" }], bgm: { track: "low", action: "play" }, choices: [{ label: "올린다" }, { label: "묻는다" }] }, state: { location: "등대 꼭대기", stats: { light: 1 }, affinity: { "이로": 5 }, inventory: { add: ["녹슨 열쇠"], remove: [] } }, log: { summary: "등대 도착", branch: true } } };

assert.throws(() => realm.turn(T1), /플레이어 차례/); // 입력 없이 GM이 먼저 말할 수 없다
await assert.rejects(realm.send("안녕"), /새 게임/);
await realm.newGame();
assert.match(wakes[0], /등불 의식\(규칙\)/); assert.doesNotMatch(wakes[0], /초안 설정/); // 확정 설정만
assert.match(wakes[0], /\| 이로 \| 동료/); assert.match(wakes[0], /플레이어: 나/); assert.match(wakes[0], /turn 1\)\n시작$/);
await assert.rejects(realm.send("또"), /기다리는 중/);
assert.throws(() => realm.turn({ narration: "x", realm: { state: { affinity: { "이로": 35 } }, ui: { choices: ["a", "b"] } } }), /바뀐 양/);
assert.throws(() => realm.turn({ narration: "x", realm: { ui: { mode: "dialogue" } } }), /turn 1/);
assert.match(realm.turn(T1), /turn 1/);
assert.throws(() => realm.turn(T1), /플레이어 차례/); // 한 입력에 한 번만
await assert.rejects(realm.play("GM이 혼자 이어 감"), /GM은/);
await settle(); t += 60000;
let s = realm.snapshot();
assert.deepEqual(s.last.choices, ["올린다", "묻는다"]); assert.equal(s.outbox.length, 0); assert.equal(s.sent, 5); // 반려 2건(연구소 로그) + 장면 + 인물 + 아이템
assert.deepEqual(realm.config().ds, DS); // DB는 제목으로 찾았다
const labs = calls.filter((c) => c.body?.parent?.data_source_id === DS.lab);
assert.equal(labs.length, 2); assert.match(labs[0].body.properties["제목"].title[0].text.content, /반려/); assert.equal(labs[0].body.properties["상태"].status.name, "해결");
const [scene, ch, lr] = calls.slice(-3);
assert.equal(scene.body.parent.data_source_id, DS.scene);
assert.equal(scene.body.properties["턴"].number, 1); assert.equal(scene.body.properties["UI 모드"].select.name, "선택지");
assert.equal(scene.body.properties["선택한 답"].rich_text[0].text.content, "시작"); assert.equal(scene.body.properties["등장"].relation[0].id, "p-iro");
assert.equal(ch.method, "PATCH"); assert.equal(ch.path, "/v1/pages/p-iro"); assert.equal(ch.body.properties["호감도"].number, 40); assert.equal(ch.body.properties["감정"].select.name, "걱정");
assert.equal(lr.body.properties["제목"].title[0].text.content, "녹슨 열쇠"); assert.equal(lr.body.properties["상태"].select.name, "✅ 확정");

// 노션이 죽어도 게임은 이어지고, 기록은 큐에 남았다가 다시 간다
fail = true;
await realm.send("선택: 올린다");
assert.match(wakes[1], /현재 호감도: 이로 40/); assert.match(wakes[1], /플레이 중 확정된 설정[^#]*녹슨 열쇠\(아이템\)/); assert.match(wakes[1], /1\. \(플레이어: 시작\) 등대 도착/); assert.match(wakes[1], /turn 2\)/);
realm.turn({ narration: "등불이 오른다. 📌 새 설정 제안: 안개의 목소리: 등불이 켜지면 들린다", realm: { ui: { mode: "event" }, state: { affinity: { "이로": -2 }, inventory: { add: ["녹슨 열쇠"] } }, log: { summary: "등불 점화" } } });
await settle();
s = realm.snapshot();
assert.match(s.err, /노션 오류 502/); assert.equal(s.outbox.length, 3); assert.deepEqual(s.last.fx, ["flash"]); // scene + char + 새 설정 (열쇠는 중복이라 빠짐)
fail = false; await realm.flush(); s = realm.snapshot();
assert.equal(s.outbox.length, 0); assert.equal(s.err, ""); assert.equal(calls.at(-2).body.properties["호감도"].number, 38); assert.equal(calls.at(-1).body.properties["제목"].title[0].text.content, "안개의 목소리");
// 요약: 서술만, 턴·기록 없음
await realm.send("요약"); assert.match(realm.turn({ narration: "지금까지…" }), /표시/); assert.equal(realm.snapshot().turns.length, 2);
// 다시 열어도 이어진다
assert.equal(createRealm({ load: () => saved, save() {}, now: () => t }).total().affinity["이로"], 3);
console.log("ok");
