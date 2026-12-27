import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { validateReport } from "./report.js";

test(
  "作品与模式跨第一次重启保留，已保存报告跨第二次重启原样取回",
  { timeout: 45000 },
  async (t) => {
    const temp = await mkdtemp(path.join(tmpdir(), "sketchcoach-test-"));
    let child, base;
    async function stop() {
      if (!child || child.exitCode !== null || child.signalCode !== null)
        return;
      const end = once(child, "exit");
      child.kill();
      await end;
    }
    t.after(async () => {
      await stop();
      if (
        path.dirname(temp) === tmpdir() &&
        path.basename(temp).startsWith("sketchcoach-test-")
      )
        await rm(temp, { recursive: true, force: true, maxRetries: 3 });
    });
    async function start() {
      child = spawn(process.execPath, ["index.js"], {
        cwd: new URL("./", import.meta.url),
        windowsHide: true,
        env: {
          ...process.env,
          SKETCHCOACH_DATA_ROOT: temp,
          USE_MOCK: "true",
          SKETCHCOACH_MODEL: "mock",
          PORT: "0",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let output = "";
      await new Promise((resolve, reject) => {
        const early = () =>
          reject(Error(output || "API exited before startup"));
        child.once("exit", early);
        child.once("error", reject);
        child.stderr.on("data", (buf) => {
          output += buf;
        });
        child.stdout.on("data", (buf) => {
          output += buf;
          const m = output.match(/http:\/\/127\.0\.0\.1:\d+/);
          if (m) {
            base = m[0] + "/api/";
            child.off("exit", early);
            resolve();
          }
        });
      });
    }
    const get = async (route) => (await fetch(base + route)).json();
    const post = (route, data) =>
      fetch(base + route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
    const patch = (route, data) =>
      fetch(base + route, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
    const bytes = await sharp({
      create: { width: 48, height: 64, channels: 3, background: "beige" },
    })
      .png()
      .toBuffer();
    async function upload(data, parent) {
      const body = new FormData();
      body.set(
        "image",
        new Blob([data], { type: "image/png" }),
        "practice.png",
      );
      body.set("goal_text", "头肩比例");
      if (parent) body.set("parent_artwork_id", String(parent));
      return fetch(base + "artworks", { method: "POST", body });
    }
    await start();
    assert.deepEqual(await get("health"), {
      ok: true,
      service: "sketchcoach-api",
    });
    assert.equal((await post("mode", { mode: "invalid" })).status, 400);
    const initialMode = await get("mode");
    assert.equal(initialMode.mode, "beginner");
    assert.equal(initialMode.tone, "friendly");
    assert.equal((await post("tone", { tone: "invalid" })).status, 400);
    assert.equal((await post("tone", { tone: "objective" })).status, 200);
    assert.equal((await get("mode")).tone, "objective");
    assert.equal((await post("mode", { mode: "advanced" })).status, 200);
    assert.equal((await upload(Buffer.from("invalid image"))).status, 400);
    assert.equal((await upload(bytes, 999)).status, 400);
    assert.deepEqual(await readdir(path.join(temp, "uploads")), []);
    const saved = await upload(bytes);
    assert.equal(saved.status, 201);
    const art = await saved.json();
    const route = "artworks/" + art.id;
    assert.equal((await patch(route, { title: 7 })).status, 400);
    assert.equal((await patch(route, { title: "x".repeat(41) })).status, 400);
    const renamed = await patch(route, { title: "  头肩练习  " });
    assert.equal(renamed.status, 200);
    assert.equal((await renamed.json()).title, "头肩练习");
    assert.equal((await get(route)).title, "头肩练习");
    assert.equal((await get("artworks"))[0].title, "头肩练习");
    await stop();
    await start();
    const persistedMode = await get("mode");
    assert.equal(persistedMode.mode, "advanced");
    assert.equal(persistedMode.tone, "objective");
    assert.equal((await get("artworks"))[0].id, art.id);
    const detail = await get(route);
    assert.equal(detail.diagnosis, null);
    assert.equal(detail.title, "头肩练习");
    assert.equal(detail.first_diagnosis_mode, null);
    assert.equal(detail.requires_self_eval, true);
    const image = await fetch(base + route + "/image");
    assert.equal(image.status, 200);
    assert.equal(
      (await sharp(Buffer.from(await image.arrayBuffer())).metadata()).height,
      64,
    );
    assert.equal((await post(route + "/diagnose", {})).status, 400);
    const generated = await post(route + "/diagnose", {
      mode: "beginner",
      self_eval: "想检查头肩比例",
    });
    assert.equal(generated.status, 201);
    const report = await generated.json();
    validateReport(report);
    assert.equal(report.mode_snapshot, "advanced");
    assert.deepEqual(report.issues[0].beginner_advice, { steps: [], why: "" });
    await stop();
    await start();
    assert.deepEqual((await get(route)).diagnosis, report);
    assert.equal((await get("artworks"))[0].has_diagnosis, true);
    assert.equal((await get(route)).requires_self_eval, false);
    const cards = JSON.parse(
      await readFile(
        new URL("../kb_cards.sample.json", import.meta.url),
        "utf8",
      ),
    );
    const allCards = await get("kb");
    assert.equal(allCards.length, cards.length);
    const referenceList = await get("references");
    assert.equal(referenceList.length, 12);
    const referenceFile = await fetch(base + "references/" + referenceList[0].file);
    assert.equal(referenceFile.status, 200);
    assert.match(referenceFile.headers.get("content-type") || "", /svg/);
    const benchmarkList = await get("benchmarks");
    assert.ok(Array.isArray(benchmarkList));
    if (benchmarkList.length) {
      assert.equal(benchmarkList.length, 10);
      const benchmarkImage = await fetch(
        base + "benchmarks/" + benchmarkList[0].file,
      );
      assert.equal(benchmarkImage.status, 200);
      const benchmarkThumb = await fetch(
        base + "benchmarks/" + benchmarkList[0].thumb,
      );
      assert.equal(benchmarkThumb.status, 200);
    }
    assert.ok(
      allCards.every((card) =>
        card.reference_assets.every((file) =>
          referenceList.some((ref) => ref.file === file),
        ),
      ),
    );
    for (const dimension of [
      "构图",
      "结构透视",
      "比例动态",
      "线条",
      "明暗",
      "空间质感",
    ]) {
      const expected = cards.filter(
        (card) => card.dimension === dimension,
      ).length;
      assert.equal(
        (await get("kb?dimension=" + encodeURIComponent(dimension))).length,
        expected,
      );
    }
    const q = new URLSearchParams({
      dimension: cards[0].dimension,
      tag: cards[0].tags[0],
    });
    assert.ok((await get("kb?" + q)).some((c) => c.kb_id === cards[0].kb_id));
    await post("mode", { mode: "beginner" });
    assert.deepEqual((await get(route)).diagnosis, report);
    const current = await (await post(route + "/diagnose", {})).json();
    assert.notEqual(current.diagnosis_id, report.diagnosis_id);
    assert.deepEqual((await get(route)).diagnosis, current);
    assert.equal(current.mode_snapshot, "beginner");
    assert.equal((await get(route)).first_diagnosis_mode, "advanced");
    assert.equal((await get("artworks"))[0].first_diagnosis_mode, "advanced");
    assert.ok(current.issues[0].beginner_advice.steps.length);
    const revision = await (await upload(bytes, art.id)).json();
    assert.equal(revision.first_diagnosis_mode, null);
    assert.deepEqual(
      (await get("artworks/" + revision.id)).versions.map((a) => a.id),
      [revision.id, art.id],
    );
    assert.equal((await patch(route, { title: "" })).status, 200);
    assert.equal((await get(route)).title, null);
    const finalDetail = await get(route);
    const bulk = await fetch(base + "artworks/" + art.id + "/diagnoses", {
      method: "DELETE",
    });
    assert.equal(bulk.status, 200);
    const bulkBody = await bulk.json();
    assert.equal(bulkBody.deleted, finalDetail.diagnoses.length);
    assert.equal(bulkBody.hidden, true);
    assert.equal((await fetch(base + route)).status, 404);
    assert.ok(!(await get("artworks")).some((item) => item.id === art.id));
    const uploadsBefore = await readdir(path.join(temp, "uploads"));
    const removed = await fetch(base + route, { method: "DELETE" });
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).deleted, 1);
    assert.equal((await fetch(base + route)).status, 404);
    assert.equal(
      (await get("artworks/" + revision.id)).parent_artwork_id,
      null,
    );
    assert.equal(
      (await readdir(path.join(temp, "uploads"))).length,
      uploadsBefore.length - 1,
    );
  },
);
