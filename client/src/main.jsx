import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const modes = { beginner: "初学者", advanced: "进阶" };
const serial = (id) => `作品序列号 ${id}`;
async function api(path, options) {
  const response = await fetch("/api/" + path, options);
  const data = await response
    .json()
    .catch(() => ({ error: "无法连接本地服务" }));
  if (!response.ok) throw Error(data.error || "请求失败，请重试");
  return data;
}
const post = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const patch = (body) => ({ ...post(body), method: "PATCH" });
function Pencil({ size = 22 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path d="M5 26l2-8L22 3l6 6-15 15zM7 18l6 6M19 6l6 6M5 26l7-2" />
        <path d="M10 21L23 8" />
      </g>
    </svg>
  );
}
function Report({ report, references = [], onReference }) {
  return (
    <section className="report">
      <div className="section-head">
        <h2>诊断报告</h2>
        <span className="chip">模拟诊断 · {modes[report.mode_snapshot]}</span>
      </div>
      <p className="muted">本周报告使用固定样例，用于体验诊断流程。</p>
      <div className="summary">
        {report.summary.three_sentences.map((s) => (
          <p key={s}>{s}</p>
        ))}
      </div>
      <h3>六维评分</h3>
      <div className="scores">
        {Object.entries(report.summary.radar).map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <meter min="0" max="5" value={v} />
            <b>{v}/5</b>
          </div>
        ))}
      </div>
      <p className="focus">
        <strong>下次练习</strong>　{report.summary.next_focus}
      </p>
      {report.issues.map((i) => {
        const reference = references.find((r) =>
          r.kb_ids.includes(i.kb_ref_id),
        );
        return (
          <article className="issue" key={i.id}>
            <small>
              {i.dimension} ·{" "}
              {{ low: "轻度", medium: "中度", high: "明显" }[i.severity]}
            </small>
            <h3>{i.problem_type}</h3>
            {report.mode_snapshot === "beginner" ? (
              <>
                <p>{i.evidence}</p>
                <ol>
                  {i.beginner_advice.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                <p>{i.beginner_advice.why}</p>
              </>
            ) : (
              <p>{i.advanced_hint}</p>
            )}
            {reference && onReference && (
              <button
                className="ref-link"
                type="button"
                onClick={() => onReference(reference)}
              >
                看结构参考 · {reference.title} ↗
              </button>
            )}
          </article>
        );
      })}
      <small className="meta">
        报告编号 {report.diagnosis_id}
        <br />
        {report.created_at}
      </small>
    </section>
  );
}
function App() {
  const [mode, setMode] = useState("beginner"),
    [ready, setReady] = useState(false),
    [choosing, setChoosing] = useState(false);
  const [works, setWorks] = useState([]),
    [active, setActive] = useState(null),
    [parent, setParent] = useState(null),
    [references, setReferences] = useState([]),
    [reference, setReference] = useState(null),
    [benchmarks, setBenchmarks] = useState([]),
    [galleryOpen, setGalleryOpen] = useState(false),
    [benchmark, setBenchmark] = useState(null);
  const [editingName, setEditingName] = useState(false),
    [nameDraft, setNameDraft] = useState("");
  const [file, setFile] = useState(null),
    [preview, setPreview] = useState(""),
    [goal, setGoal] = useState(""),
    [self, setSelf] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [drag, setDrag] = useState(false);
  const lock = useRef(false),
    picker = useRef(null),
    galleryRef = useRef(null);
  useEffect(() => {
    (async () => {
      try {
        const [, m, list, refs, bench] = await Promise.all([
          api("health"),
          api("mode"),
          api("artworks"),
          api("references").catch(() => []),
          api("benchmarks").catch(() => []),
        ]);
        setMode(m.mode);
        setWorks(list);
        setReferences(refs);
        setBenchmarks(bench);
        setReady(true);
        setChoosing(!localStorage.getItem("sketchcoach-mode-chosen"));
      } catch (e) {
        setError(e.message);
      }
    })();
  }, []);
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  async function run(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function refresh() {
    setWorks(await api("artworks"));
  }
  async function open(id) {
    const a = await api("artworks/" + id);
    setActive(a);
    setParent(null);
    setSelf("");
    setFile(null);
    setGoal("");
    setEditingName(false);
    setNameDraft("");
  }
  function beginRename() {
    setNameDraft(active.title || "");
    setEditingName(true);
  }
  async function rename(e) {
    e.preventDefault();
    const title = nameDraft.trim();
    if (title === (active.title || "")) {
      setEditingName(false);
      return;
    }
    await run(async () => {
      await api("artworks/" + active.id, patch({ title }));
      await open(active.id);
      await refresh();
      setEditingName(false);
    });
  }
  function start(source = null) {
    setActive(null);
    setParent(source);
    setFile(null);
    setGoal("");
    setSelf("");
    setError("");
  }
  function pick(f) {
    if (!f) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(f.type) ||
      f.size > 10 * 1024 * 1024
    ) {
      setError("请选择 10 MB 以内的 JPG、PNG 或 WebP 图片");
      return;
    }
    setError("");
    setFile(f);
  }
  async function diagnose(id, evalText) {
    await api(
      "artworks/" + id + "/diagnose",
      post({ self_eval: evalText || undefined }),
    );
    await open(id);
    await refresh();
  }
  async function choose(value) {
    await api("mode", post({ mode: value }));
    setMode(value);
    setChoosing(false);
    localStorage.setItem("sketchcoach-mode-chosen", "1");
    if (active?.diagnosis && active.diagnosis.mode_snapshot !== value)
      await diagnose(active.id, "");
  }
  async function upload() {
    const body = new FormData();
    body.set("image", file);
    body.set("goal_text", goal);
    if (parent) body.set("parent_artwork_id", parent.id);
    const a = await api("artworks", { method: "POST", body });
    await open(a.id);
    await refresh();
  }
  return (
    <>
      <header>
        <div className="brand">
          <i>
            <Pencil />
          </i>
          SketchCoach
        </div>
        <div className="header-actions">
          {benchmarks.length > 0 && (
            <button
              className="plain"
              type="button"
              onClick={() => {
                setBenchmark(null);
                setGalleryOpen(true);
              }}
            >
              标杆作品
            </button>
          )}
          <button
            className="plain"
            type="button"
            disabled={!ready || busy}
            onClick={() => setChoosing(true)}
          >
            {modes[mode]}模式
          </button>
        </div>
      </header>
      <main>
        <div className="title">
          <div>
            <small className="eyebrow">SKETCHBOOK</small>
            <h1>Sketch_α</h1>
          </div>
          <span className="status">
            {ready ? "本地服务在线" : "连接本地服务中"}
          </span>
        </div>
        {error && !choosing && <p role="alert">{error}</p>}
        <div className="layout">
          <section className="panel workspace">
            {!active ? (
              <>
                <div className="section-head">
                  <h2>{parent ? "上传修订稿" : "上传新作品"}</h2>
                  <Pencil />
                </div>
                {parent && <p>修订自{serial(parent.id)}</p>}
                <input
                  ref={picker}
                  type="file"
                  hidden
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    pick(e.target.files[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={busy}
                  className={"drop " + (drag ? "drag" : "")}
                  onClick={() => picker.current.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    pick(e.dataTransfer.files[0]);
                  }}
                >
                  {preview ? (
                    <>
                      <img src={preview} alt="待上传画作" />
                      <strong>更换图片</strong>
                    </>
                  ) : (
                    <>
                      <span className="sheet">
                        <Pencil size={37} />
                      </span>
                      <strong>选择或拖入画作</strong>
                      <small>JPG、PNG、WebP · 最大 10 MB</small>
                    </>
                  )}
                </button>
                <label htmlFor="goal">
                  本次练习目标 <em>选填</em>
                </label>
                <textarea
                  id="goal"
                  value={goal}
                  maxLength={500}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="例如，看看人物的头肩比例和线条层次"
                />
                <button
                  className="primary"
                  disabled={!ready || !file || busy}
                  onClick={() => run(upload)}
                >
                  保存作品　↗
                </button>
              </>
            ) : (
              <>
                <div className="section-head">
                  <div className="artwork-heading">
                    {editingName ? (
                      <form className="name-form" onSubmit={rename}>
                        <input
                          autoFocus
                          type="text"
                          value={nameDraft}
                          maxLength={40}
                          placeholder="给作品起个名字"
                          aria-label="作品名"
                          onChange={(e) => setNameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditingName(false);
                          }}
                        />
                        <button type="submit" disabled={busy}>
                          保存
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditingName(false)}
                        >
                          取消
                        </button>
                      </form>
                    ) : (
                      <>
                        <h2>{active.title || serial(active.id)}</h2>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={busy}
                          onClick={beginRename}
                          aria-label="修改作品名"
                          title="修改作品名"
                        >
                          <Pencil size={15} />
                        </button>
                        {active.title && (
                          <small className="art-id">{serial(active.id)}</small>
                        )}
                        {active.first_diagnosis_mode && (
                          <small className="first-mode">
                            初次诊断：{modes[active.first_diagnosis_mode]}
                          </small>
                        )}
                      </>
                    )}
                  </div>
                  <button
                    className="plain"
                    disabled={busy}
                    onClick={() => start()}
                  >
                    ＋ 新作品
                  </button>
                </div>
                <img
                  className="art"
                  src={active.image_url}
                  alt={"作品 " + active.id}
                />
                {active.goal_text && (
                  <p className="goal">练习目标　{active.goal_text}</p>
                )}
                <div className="versions">
                  <button disabled={busy} onClick={() => start(active)}>
                    上传修订稿
                  </button>
                  {active.versions.length > 1 &&
                    active.versions.map((v) => (
                      <button
                        key={v.id}
                        disabled={busy || active.id === v.id}
                        onClick={() => run(() => open(v.id))}
                      >
                        {serial(v.id)}
                      </button>
                    ))}
                </div>
                {active.diagnosis ? (
                  <>
                    <Report
                      report={active.diagnosis}
                      references={references}
                      onReference={setReference}
                    />
                    {active.diagnosis.mode_snapshot !== mode && (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => run(() => diagnose(active.id, ""))}
                      >
                        按当前模式重新诊断
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <label htmlFor="self">
                      作品自评{" "}
                      <em>{active.requires_self_eval ? "首次必填" : "选填"}</em>
                    </label>
                    <textarea
                      id="self"
                      maxLength={1000}
                      value={self}
                      onChange={(e) => setSelf(e.target.value)}
                      placeholder="你觉得画面哪里最需要调整？"
                    />
                    <button
                      className="primary"
                      disabled={
                        busy || (active.requires_self_eval && !self.trim())
                      }
                      onClick={() => run(() => diagnose(active.id, self))}
                    >
                      生成模拟诊断　↗
                    </button>
                  </>
                )}
              </>
            )}
          </section>
          <aside className="panel">
            <div className="section-head">
              <h2>作品历史</h2>
              <span className="count">{works.length}</span>
            </div>
            {!works.length ? (
              <p className="empty">保存后，你的作品会出现在这里。</p>
            ) : (
              works.map((w) => (
                <button
                  disabled={busy}
                  key={w.id}
                  className={
                    "history " + (active?.id === w.id ? "selected" : "")
                  }
                  onClick={() => run(() => open(w.id))}
                >
                  <img src={w.image_url} alt="" />
                  <span>
                    <strong>{w.title || w.goal_text || serial(w.id)}</strong>
                    <small>
                      {w.created_at.slice(0, 10)} ·{" "}
                      {w.has_diagnosis
                        ? "首次诊断 · " + modes[w.first_diagnosis_mode]
                        : "待诊断"}
                    </small>
                  </span>
                </button>
              ))
            )}
          </aside>
        </div>
      </main>
      {choosing && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.preventDefault();
            if (localStorage.getItem("sketchcoach-mode-chosen"))
              setChoosing(false);
          }}
          aria-labelledby="mode-title"
        >
          <h2 id="mode-title">选择练习模式</h2>
          <p className="muted">
            {active?.diagnosis
              ? "确认切换后，将生成当前作品的新报告。"
              : "选择适合你的反馈方式。"}
          </p>
          {error && <p role="alert">{error}</p>}
          {Object.entries(modes).map(([key, title]) => (
            <button
              disabled={busy}
              className="choice"
              key={key}
              onClick={() => run(() => choose(key))}
            >
              <b>{title}</b>
              <span>
                {key === "beginner"
                  ? "查看画面依据与分步练习"
                  : "查看问题位置与客观现象"}
              </span>
              <i>↗</i>
            </button>
          ))}
        </dialog>
      )}
      {reference && (
        <dialog
          className="reference-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.preventDefault();
            setReference(null);
          }}
          aria-labelledby="reference-title"
        >
          <div className="reference-head">
            <div>
              <small className="eyebrow">STRUCTURE REFERENCE</small>
              <h2 id="reference-title">{reference.title}</h2>
            </div>
            <button
              className="plain"
              type="button"
              onClick={() => setReference(null)}
            >
              关闭
            </button>
          </div>
          <p>{reference.tip}</p>
          <img
            className="reference-image"
            src={"/api/references/" + reference.file}
            alt={reference.title}
          />
          <small className="muted">
            {reference.dimension} · {reference.part} · {reference.difficulty}
          </small>
        </dialog>
      )}
      {galleryOpen && (
        <dialog
          className="gallery-dialog"
          ref={(el) => {
            galleryRef.current = el;
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.preventDefault();
            setGalleryOpen(false);
            setBenchmark(null);
          }}
          aria-labelledby="gallery-title"
        >
          <div className="reference-head">
            <div>
              <small className="eyebrow">BENCHMARK WORKS</small>
              <h2 id="gallery-title">标杆作品</h2>
            </div>
            <button
              className="plain"
              type="button"
              onClick={() => {
                setGalleryOpen(false);
                setBenchmark(null);
              }}
            >
              关闭
            </button>
          </div>
          <p className="muted">
            外部作品，版权归原作者，仅本地学习参考，请勿再分发。
          </p>
          {benchmark ? (
            <div className="benchmark-detail">
              <button
                className="plain"
                type="button"
                onClick={() => {
                  setBenchmark(null);
                  galleryRef.current?.scrollTo({ top: 0 });
                }}
              >
                ← 返回列表
              </button>
              <h3>{benchmark.title}</h3>
              <p>{benchmark.study}</p>
              <small className="muted">{benchmark.tags.join(" · ")}</small>
              <img
                src={"/api/benchmarks/" + benchmark.file}
                alt={benchmark.title}
              />
              <p className="benchmark-links">
                <a
                  href={benchmark.source_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看原帖 ↗
                </a>
                {benchmark.original_source && (
                  <a
                    href={benchmark.original_source}
                    target="_blank"
                    rel="noreferrer"
                  >
                    作者原帖 ↗
                  </a>
                )}
              </p>
            </div>
          ) : (
            <div className="benchmark-grid">
              {benchmarks.map((item) => (
                <button
                  className="benchmark-card"
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setBenchmark(item);
                    galleryRef.current?.scrollTo({ top: 0 });
                  }}
                >
                  <img
                    src={"/api/benchmarks/" + item.thumb}
                    alt={item.title}
                    loading="lazy"
                  />
                  <strong>{item.title}</strong>
                  <small>{item.tags.join(" · ")}</small>
                </button>
              ))}
            </div>
          )}
        </dialog>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
