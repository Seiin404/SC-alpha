import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const modes = { beginner: "初学者", advanced: "进阶" };
const tones = { friendly: "友好", objective: "客观" };
const serial = (id) => `作品序列号 ${id}`;
const formatDate = (value) =>
  new Date(value).toLocaleString("zh-CN", { hour12: false });
function evidencePoints(issue) {
  const text = `${issue?.evidence || ""} ${issue?.advanced_hint || ""}`;
  return [
    ...text.matchAll(
      /\[(\d{1,3}(?:\.\d+)?)\s*,\s*(\d{1,3}(?:\.\d+)?)\]/g,
    ),
  ]
    .map(([, x, y]) => [Number(x), Number(y)])
    .filter(([x, y]) => x >= 0 && x <= 1000 && y >= 0 && y <= 1000)
    .slice(0, 3);
}
async function api(path, options) {
  const response = await fetch("/api/" + path, options);
  const data = await response
    .json()
    .catch(() => ({ error: "无法连接本地服务" }));
  if (!response.ok) {
    const error = Error(data.error || "请求失败，请重试");
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  return data;
}
const post = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const patch = (body) => ({ ...post(body), method: "PATCH" });
function inlineMarkdown(text) {
  const pattern =
    /(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_)/g;
  const nodes = [];
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > lastIndex)
      nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith("***"))
      nodes.push(
        <strong key={match.index}>
          <em>{token.slice(3, -3)}</em>
        </strong>,
      );
    else if (token.startsWith("**") || token.startsWith("__"))
      nodes.push(<strong key={match.index}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`"))
      nodes.push(<code key={match.index}>{token.slice(1, -1)}</code>);
    else nodes.push(<em key={match.index}>{token.slice(1, -1)}</em>);
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function isMarkdownBlockStart(line) {
  return /^\s{0,3}(```|#{1,6}\s|\d+[.)]\s|[-*+]\s)/.test(line);
}

function MarkdownAnswer({ text }) {
  const lines = String(text || "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const blocks = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const code = [];
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ type: "pre", text: code.join("\n") });
      continue;
    }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: "heading", text: heading[2] });
      index += 1;
      continue;
    }
    const ordered = line.match(/^\s{0,3}(\d+)[.)]\s+(.*)$/);
    if (ordered) {
      const items = [];
      const start = Number(ordered[1]);
      while (index < lines.length) {
        const item = lines[index].match(/^\s{0,3}\d+[.)]\s+(.*)$/);
        if (!item) break;
        items.push(item[1]);
        index += 1;
      }
      blocks.push({ type: "ol", start, items });
      continue;
    }
    const unordered = line.match(/^\s{0,3}[-*+]\s+(.*)$/);
    if (unordered) {
      const items = [];
      while (index < lines.length) {
        const item = lines[index].match(/^\s{0,3}[-*+]\s+(.*)$/);
        if (!item) break;
        items.push(item[1]);
        index += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }
    const paragraph = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !isMarkdownBlockStart(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push({ type: "p", lines: paragraph });
  }
  return (
    <div className="qa-markdown">
      {blocks.map((block, blockIndex) => {
        if (block.type === "pre")
          return (
            <pre key={blockIndex}>
              <code>{block.text}</code>
            </pre>
          );
        if (block.type === "heading")
          return (
            <h4 key={blockIndex}>{inlineMarkdown(block.text)}</h4>
          );
        if (block.type === "ol" || block.type === "ul") {
          const List = block.type;
          return (
            <List
              key={blockIndex}
              {...(block.type === "ol" && block.start !== 1
                ? { start: block.start }
                : {})}
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{inlineMarkdown(item)}</li>
              ))}
            </List>
          );
        }
        return (
          <p key={blockIndex}>
            {block.lines.map((line, lineIndex) => (
              <React.Fragment key={lineIndex}>
                {lineIndex > 0 && <br />}
                {inlineMarkdown(line)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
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
function DiagnosisHistory({
  diagnoses = [],
  currentId,
  reportId,
  onViewDiagnosis,
  onDeleteDiagnosis,
  onDeleteAllDiagnoses,
  showHeading = true,
}) {
  if (!diagnoses.length) return null;
  return (
    <div className="diagnosis-history">
      <div className="diagnosis-history-head">
        {showHeading && (
          <h3>
            历史诊断记录{" "}
            <small>
              {diagnoses.length} 次诊断 · 重诊{" "}
              {Math.max(0, diagnoses.length - 1)} 次
            </small>
          </h3>
        )}
        {onDeleteAllDiagnoses && (
          <button
            className="plain danger"
            type="button"
            onClick={onDeleteAllDiagnoses}
            title="删除当前作品的全部诊断记录"
          >
            一键删除
          </button>
        )}
      </div>
      {diagnoses.map((item) => {
        const isCurrent = item.id === currentId;
        const isViewing = item.id === reportId;
        return (
          <div
            className={
              "diagnosis-row" +
              (isCurrent ? " current" : "") +
              (isViewing ? " viewing" : "")
            }
            key={item.id}
          >
            <button
              className="diagnosis-main"
              type="button"
              onClick={() => onViewDiagnosis?.(item)}
            >
              <b>
                {modes[item.mode_snapshot] || item.mode_snapshot}
                {isCurrent && <em>当前</em>}
                {isViewing && !isCurrent && <em>查看中</em>}
              </b>
              <small>
                {formatDate(item.created_at)} · {item.id}
              </small>
            </button>
            {onDeleteDiagnosis && (
              <button
                className="history-delete diagnosis-delete"
                type="button"
                title="删除诊断记录"
                aria-label="删除诊断记录"
                onClick={() => onDeleteDiagnosis(item)}
              >
                <img src="/trash-delete-circle.webp" alt="" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
function WorksHistory({
  works,
  activeId,
  busy,
  onOpen,
  onDelete,
  showHeading = true,
}) {
  return (
    <div className="works-history">
      {showHeading && (
        <div className="section-head">
          <h2>作品历史</h2>
          <span className="count">{works.length}</span>
        </div>
      )}
      {!works.length ? (
        <p className="empty">保存后，你的作品会出现在这里。</p>
      ) : (
        works.map((w) => (
          <div
            className={
              "history-row" + (activeId === w.id ? " selected" : "")
            }
            key={w.id}
          >
            <button
              disabled={busy}
              className={
                "history " + (activeId === w.id ? "selected" : "")
              }
              onClick={() => onOpen(w.id)}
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
            {onDelete && (
              <button
                className="history-delete"
                type="button"
                disabled={busy}
                title="删除作品"
                aria-label={
                  "删除作品：" + (w.title || w.goal_text || serial(w.id))
                }
                onClick={() => onDelete(w)}
              >
                <img src="/trash-delete-circle.webp" alt="" />
              </button>
            )}
          </div>
        ))
      )}
    </div>
  );
}
function Report({
  report,
  references = [],
  onReference,
  focusIssue,
  onFocusIssue,
  onOpenBbox,
  onEditBbox,
  diagnoses = [],
  currentId,
  onViewDiagnosis,
  onDeleteDiagnosis,
  onDeleteAllDiagnoses,
  onOpenQa,
}) {
  return (
    <section className="report">
      <div className="section-head">
        <h2>诊断报告</h2>
        <span className="chip">视觉诊断 · {modes[report.mode_snapshot]}</span>
        <button className="plain qa-jump" type="button" onClick={onOpenQa}>
          继续追问
        </button>
      </div>
      <p className="muted">根据上传画作生成，仅评六维基本功。</p>
      {report.issues.length === 0 && (
        <p className="empty-report" role="status">
          本次没有生成可定位的问题。这可能表示画面完成度较高，也可能是模型没有找到可靠证据；请把它当作低置信度结果，建议重新生成或换一张图。
        </p>
      )}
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
      {report.issues.map((i, index) => {
        const reference = references.find((r) =>
          r.kb_ids.includes(i.kb_ref_id),
        );
        return (
          <article
            className={"issue" + (focusIssue === index ? " focus" : "")}
            key={`${i.id}-${index}`}
            onClick={() => {
              onFocusIssue?.(index);
              document
                .querySelector(".art-wrap")
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          >
            <small>
              <b className="issue-number">{index + 1}</b>
              {i.dimension} ·{" "}
              {{ low: "轻度", medium: "中度", high: "明显" }[i.severity]}
            </small>
            <h3>{i.problem_type}</h3>
            {report.mode_snapshot === "beginner" ? (
              <>
                <p>{i.evidence}</p>
                {i.beginner_advice?.steps?.length ? (
                  <ol>
                    {i.beginner_advice.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted">本条暂无分步建议。</p>
                )}
                {i.beginner_advice?.why && <p>{i.beginner_advice.why}</p>}
              </>
            ) : (
              <p>{i.advanced_hint}</p>
            )}
            {i.bbox && onOpenBbox && (
              <button
                className="ref-link"
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenBbox(i);
                }}
              >
                放大定位 ↗
              </button>
            )}
            {!i.bbox && (
              <small className="muted">该问题没有可靠定位，请结合文字判断。</small>
            )}
            {onEditBbox && (
              <button
                className="ref-link"
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditBbox(i, index);
                }}
              >
                校正框选
              </button>
            )}
            {reference && onReference && (
              <button
                className="ref-link"
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onReference(reference);
                }}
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
      <div className="report-history">
        <DiagnosisHistory
          diagnoses={diagnoses}
          currentId={currentId}
          reportId={report.diagnosis_id}
          onViewDiagnosis={onViewDiagnosis}
          onDeleteDiagnosis={onDeleteDiagnosis}
          onDeleteAllDiagnoses={onDeleteAllDiagnoses}
        />
      </div>
    </section>
  );
}
function QaPanel({
  state,
  question,
  onQuestion,
  onAsk,
  busy,
  error,
  focusMessageId,
  pendingQuestion,
  onFocus,
  onRetry,
  onStop,
}) {
  const messages = state?.messages || [];
  const messagesRef = useRef(null);
  const completedUsers = messages.filter(
    (message) => message.role === "user",
  ).length;
  const serverPending = Boolean(state && state.used > completedUsers);
  const showThinking = Boolean(pendingQuestion) || serverPending;
  useEffect(() => {
    const container = messagesRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages.length, pendingQuestion, showThinking]);
  const lockedMessage = state?.locked
    ? state.remaining === 0
      ? `本报告的 ${state.limit} 次追问额度已用完`
      : "今日追问次数已用完，明天再来。"
    : "";
  return (
    <section className="qa-panel" id="qa-panel">
      <div className="section-head">
        <h2>追问</h2>
        <span className="chip">
          {state
            ? state.locked
              ? "已锁定"
              : `剩余 ${state.remaining}/${state.limit}`
            : "加载中"}
        </span>
      </div>
      <p className="muted">
        围绕当前报告继续提问；只有部位明确且有把握时，回答才会在原图上画出定位框。
      </p>
      {!state && !error && <p className="empty">正在读取追问记录…</p>}
      {error && (
        <button className="plain" type="button" onClick={onRetry}>
          重新加载追问
        </button>
      )}
      {(messages.length > 0 || showThinking) && (
        <div className="qa-messages" ref={messagesRef}>
          {messages.map((message) => {
            const isAssistant = message.role === "assistant";
            const boxes = Array.isArray(message.focus_boxes)
              ? message.focus_boxes
              : [];
            return (
              <article
                className={
                  `qa-message ${message.role}` +
                  (isAssistant && focusMessageId === message.id ? " active" : "")
                }
                key={message.id}
                data-qa-message-id={isAssistant ? message.id : undefined}
                onClick={() => {
                  if (!isAssistant) return;
                  onFocus?.(boxes, message.id);
                  if (boxes.length)
                    document
                      .querySelector(".art-wrap")
                      ?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      });
                }}
              >
                <small>{isAssistant ? "AI" : "user"}</small>
                {isAssistant ? (
                  <MarkdownAnswer text={message.content} />
                ) : (
                  <p>{message.content}</p>
                )}
                {isAssistant && boxes.length > 0 && (
                  <small className="qa-focus-hint">
                    点击高亮 {boxes.length} 个红色定位框
                  </small>
                )}
              </article>
            );
          })}
          {pendingQuestion && (
            <article className="qa-message user pending">
              <small>user</small>
              <p>{pendingQuestion}</p>
            </article>
          )}
          {showThinking && (
            <article
              className="qa-message assistant thinking"
              role="status"
              aria-live="polite"
              aria-label="正在思考"
            >
              <small>AI</small>
              <div className="qa-thinking">
                <span className="qa-thinking-text">正在思考</span>
                <span className="qa-thinking-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            </article>
          )}
        </div>
      )}
      {!messages.length && state && !showThinking && (
        <p className="empty">还没有追问，可以在下面输入问题。</p>
      )}
      {state?.locked ? (
        <p className="qa-locked">{lockedMessage}</p>
      ) : (
        <form
          className="qa-form"
          onSubmit={(event) => {
            event.preventDefault();
            onAsk?.();
          }}
        >
          <input
            value={question}
            maxLength={500}
            disabled={busy || !state}
            onChange={(event) => onQuestion?.(event.target.value)}
            placeholder="围绕当前报告提问，例如：这个部位怎么改？"
            aria-label="追问内容"
          />
          {busy ? (
            <button
              className="qa-stop"
              type="button"
              onClick={onStop}
              aria-label="停止等待回答"
              title="停止等待回答"
            >
              <span className="qa-stop-square" aria-hidden="true" />
            </button>
          ) : (
            <button
              className="primary"
              type="submit"
              disabled={!state || !question.trim()}
            >
              发送
            </button>
          )}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
function BboxViewer({ imageUrl, issue, onClose }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    if (!issue) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const image = new Image();
    image.onload = () => {
      const context = canvas.getContext("2d");
      const width = canvas.width;
      const height = canvas.height;
      const imageWidth = image.naturalWidth;
      const imageHeight = image.naturalHeight;
      let sx = 0;
      let sy = 0;
      let sw = imageWidth;
      let sh = imageHeight;
      if (issue.bbox) {
        const [x1, y1, x2, y2] = issue.bbox;
        const paddingX = Math.max(30, (x2 - x1) * 0.35);
        const paddingY = Math.max(30, (y2 - y1) * 0.35);
        const left = Math.max(0, ((x1 - paddingX) / 1000) * imageWidth);
        const top = Math.max(0, ((y1 - paddingY) / 1000) * imageHeight);
        const right = Math.min(
          imageWidth,
          ((x2 + paddingX) / 1000) * imageWidth,
        );
        const bottom = Math.min(
          imageHeight,
          ((y2 + paddingY) / 1000) * imageHeight,
        );
        if (right > left && bottom > top) {
          sx = left;
          sy = top;
          sw = right - left;
          sh = bottom - top;
        }
      }
      const scale = Math.min(width / sw, height / sh);
      const drawWidth = sw * scale;
      const drawHeight = sh * scale;
      const dx = (width - drawWidth) / 2;
      const dy = (height - drawHeight) / 2;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, sx, sy, sw, sh, dx, dy, drawWidth, drawHeight);
      if (issue.bbox) {
        const [x1, y1, x2, y2] = issue.bbox;
        const bx = dx + ((x1 / 1000) * imageWidth - sx) * scale;
        const by = dy + ((y1 / 1000) * imageHeight - sy) * scale;
        const bw = ((x2 - x1) / 1000) * imageWidth * scale;
        const bh = ((y2 - y1) / 1000) * imageHeight * scale;
        context.fillStyle = "rgba(226,87,76,.14)";
        context.fillRect(bx, by, bw, bh);
        context.strokeStyle = "#e2574c";
        context.lineWidth = 5;
        context.setLineDash([]);
        context.strokeRect(bx, by, bw, bh);
      }
      const points = evidencePoints(issue).filter(
        ([x, y]) =>
          !issue.bbox ||
          (x >= issue.bbox[0] &&
            x <= issue.bbox[2] &&
            y >= issue.bbox[1] &&
            y <= issue.bbox[3]),
      );
      for (const [x, y] of points) {
        const px = dx + ((x / 1000) * imageWidth - sx) * scale;
        const py = dy + ((y / 1000) * imageHeight - sy) * scale;
        if (
          px < dx ||
          px > dx + drawWidth ||
          py < dy ||
          py > dy + drawHeight
        )
          continue;
        context.beginPath();
        context.arc(px, py, 8, 0, Math.PI * 2);
        context.fillStyle = "#fff";
        context.fill();
        context.lineWidth = 4;
        context.strokeStyle = "#e2574c";
        context.stroke();
      }
    };
    image.src = imageUrl;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      image.onload = null;
      window.removeEventListener("keydown", onKey);
    };
  }, [imageUrl, issue, onClose]);

  if (!issue) return null;
  return (
    <div className="bbox-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="bbox-card" onClick={(event) => event.stopPropagation()}>
        <div className="bbox-head">
          <div>
            <small className="eyebrow">PROBLEM ZOOM</small>
            <h3>
              {issue.id} · {issue.problem_type}
            </h3>
          </div>
          <button className="plain" type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <canvas
          ref={canvasRef}
          width={760}
          height={520}
          className="bbox-canvas"
        />
        <p className="bbox-hint">
          红框为报告中的问题部位，白色圆点是模型给出的具体位置。
        </p>
        <p className="bbox-evidence">{issue.evidence}</p>
        {!issue.bbox && (
          <p className="muted">该问题没有可靠定位，当前展示整张画。</p>
        )}
      </div>
    </div>
  );
}
function BboxEditor({ imageUrl, issue, onClose, onSave }) {
  const [draft, setDraft] = useState(issue.bbox || null);
  const [start, setStart] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const frameRef = useRef(null);

  const point = (event) => {
    const rect = frameRef.current.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(1000, Math.round(((event.clientX - rect.left) / rect.width) * 1000)),
    );
    const y = Math.max(
      0,
      Math.min(1000, Math.round(((event.clientY - rect.top) / rect.height) * 1000)),
    );
    return [x, y];
  };
  const down = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const [x, y] = point(event);
    setStart([x, y]);
    setDraft([x, y, x, y]);
  };
  const move = (event) => {
    if (!start) return;
    const [x, y] = point(event);
    setDraft([
      Math.min(start[0], x),
      Math.min(start[1], y),
      Math.max(start[0], x),
      Math.max(start[1], y),
    ]);
  };
  const up = (event) => {
    if (start) {
      const [x, y] = point(event);
      const bbox = [
        Math.min(start[0], x),
        Math.min(start[1], y),
        Math.max(start[0], x),
        Math.max(start[1], y),
      ];
      if ((bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) >= 1000) setDraft(bbox);
      else setDraft(issue.bbox || null);
    }
    setStart(null);
  };
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  const draftArea = draft
    ? (draft[2] - draft[0]) * (draft[3] - draft[1])
    : 0;

  return (
    <div className="bbox-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="bbox-card" onClick={(event) => event.stopPropagation()}>
        <div className="bbox-head">
          <div>
            <small className="eyebrow">BBOX CORRECTION</small>
            <h3>
              校正框选 · {issue.id} {issue.problem_type}
            </h3>
          </div>
          <button className="plain" type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <p className="bbox-editor-hint">
          在图上按住拖拽，重新框住问题部位；虚线是原框，红框是新框。
        </p>
        <div
          className="bbox-editor-stage"
          ref={frameRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <img src={imageUrl} alt="" draggable={false} />
          <svg
            className="bbox-editor-svg"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {issue.bbox && (
              <rect
                className="bbox-editor-original"
                x={issue.bbox[0]}
                y={issue.bbox[1]}
                width={Math.max(1, issue.bbox[2] - issue.bbox[0])}
                height={Math.max(1, issue.bbox[3] - issue.bbox[1])}
              />
            )}
            {draft && (
              <rect
                className="bbox-editor-draft"
                x={draft[0]}
                y={draft[1]}
                width={Math.max(1, draft[2] - draft[0])}
                height={Math.max(1, draft[3] - draft[1])}
              />
            )}
          </svg>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="bbox-editor-actions">
          <button className="plain" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="primary"
            type="button"
            disabled={saving || !draft || draftArea < 1000}
            onClick={save}
          >
            {saving ? "保存中…" : "保存框选"}
          </button>
        </div>
      </div>
    </div>
  );
}
function App() {
  const [mode, setMode] = useState("beginner"),
    [ready, setReady] = useState(false),
    [choosing, setChoosing] = useState(false);
  const [tone, setTone] = useState("friendly"),
    [choosingTone, setChoosingTone] = useState(false),
    [regenPrompt, setRegenPrompt] = useState(false);
  const [works, setWorks] = useState([]),
    [active, setActive] = useState(null),
    [parent, setParent] = useState(null),
    [references, setReferences] = useState([]),
    [reference, setReference] = useState(null),
    [benchmarks, setBenchmarks] = useState([]),
    [galleryOpen, setGalleryOpen] = useState(false),
    [benchmark, setBenchmark] = useState(null),
    [bboxIssue, setBboxIssue] = useState(null),
    [bboxEdit, setBboxEdit] = useState(null),
    [confirmDelete, setConfirmDelete] = useState(null),
    [confirmDeleteAll, setConfirmDeleteAll] = useState(false),
    [confirmWorkDelete, setConfirmWorkDelete] = useState(null),
    [viewingReport, setViewingReport] = useState(null),
    [worksOpen, setWorksOpen] = useState(false),
    [focusIssue, setFocusIssue] = useState(null),
    [qaState, setQaState] = useState(null),
    [qaQuestion, setQaQuestion] = useState(""),
    [qaBusy, setQaBusy] = useState(false),
    [qaError, setQaError] = useState(""),
    [qaFocus, setQaFocus] = useState([]),
    [qaFocusMessageId, setQaFocusMessageId] = useState(null),
    [qaPendingQuestion, setQaPendingQuestion] = useState(""),
    [mobilePane, setMobilePane] = useState("report"),
    [qaRetry, setQaRetry] = useState(0);
  const [editingName, setEditingName] = useState(false),
    [nameDraft, setNameDraft] = useState("");
  const [file, setFile] = useState(null),
    [preview, setPreview] = useState(""),
    [goal, setGoal] = useState(""),
    [self, setSelf] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [drag, setDrag] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false),
    [diagnoseProgress, setDiagnoseProgress] = useState(0),
    [diagnoseSeconds, setDiagnoseSeconds] = useState(0);
  const lock = useRef(false),
    picker = useRef(null),
    galleryRef = useRef(null),
    qaRequestRef = useRef(0),
    qaAbortRef = useRef(null),
    qaLoadAbortRef = useRef(null),
    qaActiveIdRef = useRef(null);
  useEffect(() => {
    if (!diagnosing) return;
    const started = Date.now();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = setInterval(() => {
      setDiagnoseSeconds(Math.floor((Date.now() - started) / 1000));
      setDiagnoseProgress((value) =>
        value >= 100
          ? 100
          : value >= 92
            ? 92
            : Math.min(92, value + Math.max(0.8, (92 - value) * 0.04)),
      );
    }, 400);
    return () => {
      clearInterval(timer);
      document.body.style.overflow = previousOverflow;
    };
  }, [diagnosing]);
  const displayReport = viewingReport || active?.diagnosis;
  useEffect(() => {
    qaAbortRef.current?.abort();
    qaAbortRef.current = null;
    qaLoadAbortRef.current?.abort();
    qaLoadAbortRef.current = null;
    setQaPendingQuestion("");
    setQaQuestion("");
    setMobilePane("report");
  }, [displayReport?.diagnosis_id]);
  useEffect(() => {
    const id = displayReport?.diagnosis_id;
    qaActiveIdRef.current = id || null;
    const generation = ++qaRequestRef.current;
    setQaBusy(false);
    setQaState(null);
    setQaPendingQuestion("");
    setQaError("");
    setQaFocus([]);
    setQaFocusMessageId(null);
    if (!id) return;
    let cancelled = false;
    let timer;
    let activeController = null;
    const load = async () => {
      if (cancelled || qaRequestRef.current !== generation) return;
      const controller = new AbortController();
      activeController = controller;
      qaLoadAbortRef.current = controller;
      try {
        const state = await api("diagnoses/" + id + "/qa", {
          signal: controller.signal,
        });
        if (cancelled || qaRequestRef.current !== generation) return;
        setQaState(state);
        setQaError("");
        const completedUsers = state.messages.filter(
          (message) => message.role === "user",
        ).length;
        const serverPending = state.used > completedUsers;
        const dailyLocked = state.locked && state.remaining > 0;
        if (
          !cancelled &&
          qaRequestRef.current === generation &&
          (serverPending || dailyLocked)
        )
          timer = setTimeout(load, serverPending ? 1000 : 30000);
      } catch (requestError) {
        if (
          !cancelled &&
          qaRequestRef.current === generation &&
          !controller.signal.aborted
        )
          setQaError(requestError.message);
      } finally {
        if (qaLoadAbortRef.current === controller)
          qaLoadAbortRef.current = null;
      }
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      activeController?.abort();
      if (qaLoadAbortRef.current === activeController)
        qaLoadAbortRef.current = null;
    };
  }, [displayReport?.diagnosis_id, qaRetry]);
  useEffect(() => {
    if (!displayReport?.diagnosis_id) return;
    const onVisibility = () => {
      if (document.visibilityState === "visible" && qaState?.locked)
        setQaRetry((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [displayReport?.diagnosis_id, qaState?.locked]);
  useEffect(() => {
    (async () => {
      try {
        const [, m, list, refs, bench] = await Promise.all([
          api("health"),
          api("mode"),
          api("artworks"),
          api("references").catch(() => []),
          api("benchmarks", { cache: "no-store" }).catch(() => []),
        ]);
        setMode(m.mode);
        setTone(m.tone === "objective" ? "objective" : "friendly");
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
    setFocusIssue(null);
    setBboxIssue(null);
    setBboxEdit(null);
    setConfirmDelete(null);
    setConfirmWorkDelete(null);
    setViewingReport(null);
    setWorksOpen(false);
    setRegenPrompt(false);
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
    setFocusIssue(null);
    setBboxIssue(null);
    setBboxEdit(null);
    setConfirmDelete(null);
    setConfirmWorkDelete(null);
    setViewingReport(null);
    setWorksOpen(false);
    setRegenPrompt(false);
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
    setDiagnosing(true);
    setDiagnoseProgress(0);
    setDiagnoseSeconds(0);
    try {
      await api(
        "artworks/" + id + "/diagnose",
        post({ self_eval: evalText || undefined }),
      );
      await open(id);
      await refresh();
      setDiagnoseProgress(100);
      await new Promise((resolve) => setTimeout(resolve, 350));
    } finally {
      setDiagnosing(false);
    }
  }
  async function choose(value) {
    await api("mode", post({ mode: value }));
    setMode(value);
    setChoosing(false);
    localStorage.setItem("sketchcoach-mode-chosen", "1");
    if (active?.diagnosis && active.diagnosis.mode_snapshot !== value)
      setRegenPrompt(true);
  }
  async function regenerateAfterModeChange() {
    if (!active) return;
    setRegenPrompt(false);
    await run(() => diagnose(active.id, ""));
  }
  async function chooseTone(value) {
    if (value === tone) {
      setChoosingTone(false);
      return;
    }
    await api("tone", post({ tone: value }));
    setTone(value);
    setChoosingTone(false);
    setViewingReport(null);
    if (active?.diagnosis) await diagnose(active.id, "");
  }
  async function removeDiagnosis() {
    if (!confirmDelete || !active) return;
    await run(async () => {
      const result = await api("diagnoses/" + confirmDelete.id, {
        method: "DELETE",
      });
      if (result.diagnosis) {
        setViewingReport(null);
        await open(active.id);
      } else {
        setActive(null);
        setParent(null);
        setViewingReport(null);
        setWorksOpen(false);
        setFocusIssue(null);
        setBboxIssue(null);
        setBboxEdit(null);
      }
      await refresh();
      setConfirmDelete(null);
    });
  }
  async function removeAllDiagnoses() {
    if (!active) return;
    await run(async () => {
      await api("artworks/" + active.id + "/diagnoses", {
        method: "DELETE",
      });
      setActive(null);
      setParent(null);
      setViewingReport(null);
      setWorksOpen(false);
      setFocusIssue(null);
      setBboxIssue(null);
      setBboxEdit(null);
      await refresh();
      setConfirmDeleteAll(false);
    });
  }
  async function removeWork() {
    if (!confirmWorkDelete) return;
    const work = confirmWorkDelete;
    await run(async () => {
      await api("artworks/" + work.id, { method: "DELETE" });
      if (active?.id === work.id) {
        start();
      } else if (active) {
        await open(active.id);
      } else {
        setWorksOpen(false);
      }
      await refresh();
      setConfirmWorkDelete(null);
      setWorksOpen(false);
    });
  }
  async function viewDiagnosis(item) {
    if (!item || !active) return;
    setWorksOpen(false);
    if (active.diagnosis?.diagnosis_id === item.id) {
      setViewingReport(null);
      setFocusIssue(null);
      return;
    }
    await run(async () => {
      const report = await api("diagnoses/" + item.id);
      setViewingReport(report);
      setFocusIssue(null);
      setBboxIssue(null);
      document
        .querySelector(".art-wrap")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
  async function askQa() {
    const text = qaQuestion.trim();
    const report = displayReport;
    if (!text || !report || qaBusy) return;
    const diagnosisId = report.diagnosis_id;
    qaLoadAbortRef.current?.abort();
    qaLoadAbortRef.current = null;
    const requestId = ++qaRequestRef.current;
    const controller = new AbortController();
    qaAbortRef.current = controller;
    const isCurrent = () =>
      qaActiveIdRef.current === diagnosisId &&
      qaRequestRef.current === requestId;
    setQaBusy(true);
    setQaError("");
    setQaPendingQuestion(text);
    setQaQuestion("");
    try {
      const state = await api(
        "diagnoses/" + diagnosisId + "/qa",
        { ...post({ question: text }), signal: controller.signal },
      );
      if (!isCurrent()) return;
      setQaPendingQuestion("");
      setQaState(state);
      const last = [...state.messages]
        .reverse()
        .find((message) => message.role === "assistant");
      setQaFocus(last?.focus_boxes || []);
      setQaFocusMessageId(last?.id || null);
    } catch (requestError) {
      if (!isCurrent()) return;
      setQaPendingQuestion("");
      setQaQuestion(text);
      if (controller.signal.aborted || requestError.name === "AbortError") {
        setQaError("已停止等待回答，可以重新发送。");
        return;
      }
      setQaError(requestError.message);
      if (requestError.status === 429) {
        try {
          const fresh = await api("diagnoses/" + diagnosisId + "/qa");
          if (isCurrent()) setQaState(fresh);
        } catch {
          // 保留 429 错误提示，输入框继续由手动刷新/切换报告复位。
        }
      }
    } finally {
      if (qaAbortRef.current === controller) qaAbortRef.current = null;
      if (qaRequestRef.current === requestId) setQaBusy(false);
    }
  }
  function stopQa() {
    qaAbortRef.current?.abort();
  }
  function switchMobilePane(pane) {
    setMobilePane(pane);
    setTimeout(() => {
      const target =
        pane === "qa"
          ? document.querySelector("#qa-panel")
          : document.querySelector(".mobile-pane-tabs");
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  }
  function focusQaBoxMessage() {
    if (!qaFocusMessageId) return;
    setMobilePane("qa");
    setTimeout(() => {
      document
        .querySelector(`[data-qa-message-id="${qaFocusMessageId}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 0);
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
  function openGallery() {
    setBenchmark(null);
    setGalleryOpen(true);
    api("benchmarks", { cache: "no-store" })
      .then(setBenchmarks)
      .catch(() => {});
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
              onClick={openGallery}
            >
              标杆作品
            </button>
          )}
          <button
            className="plain"
            type="button"
            disabled={!ready || busy}
            onClick={() => setChoosingTone(true)}
            title="选择措辞方式"
          >
            措辞选择
          </button>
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
          <span
            className={
              ready && works.length > 0
                ? "status status-desktop"
                : "status"
            }
          >
            {ready ? "本地服务在线" : "连接本地服务中"}
          </span>
          {ready && works.length > 0 && (
            <button
              className="status status-history"
              type="button"
              disabled={busy}
              onClick={() => setWorksOpen(true)}
              title="查看作品历史"
              aria-label="本地服务，查看作品历史"
              aria-haspopup="dialog"
            >
              本地服务
              <em>{works.length}</em>
            </button>
          )}
        </div>
        {error && !choosing && !choosingTone && (
          <p role="alert">{error}</p>
        )}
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
                <div className="art-wrap">
                  <img
                    className="art"
                    src={active.image_url}
                    alt={"作品 " + active.id}
                  />
                  {displayReport && displayReport.issues?.some((i) => i.bbox) && (
                    <svg
                      className={
                        "art-bbox diagnosis-layer" +
                        (focusIssue != null ? " has-focus" : "")
                      }
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      {displayReport.issues.map((i, index) =>
                        i.bbox ? (
                          <g key={`${i.id}-${index}`}>
                            <rect
                              className={`bbox-line ${i.severity}${focusIssue === index ? " focus" : ""}`}
                              x={i.bbox[0]}
                              y={i.bbox[1]}
                              width={Math.max(1, i.bbox[2] - i.bbox[0])}
                              height={Math.max(1, i.bbox[3] - i.bbox[1])}
                            >
                              <title>{i.problem_type}</title>
                            </rect>
                            <text
                              className={`bbox-label ${i.severity}`}
                              x={i.bbox[0] + 8}
                              y={i.bbox[1] + 28}
                            >
                              {index + 1}
                            </text>
                            {evidencePoints(i)
                              .filter(
                                ([x, y]) =>
                                  x >= i.bbox[0] &&
                                  x <= i.bbox[2] &&
                                  y >= i.bbox[1] &&
                                  y <= i.bbox[3],
                              )
                              .map(([x, y], pointIndex) => (
                                <circle
                                  key={`point-${pointIndex}`}
                                  className="bbox-point"
                                  cx={x}
                                  cy={y}
                                  r={11}
                                >
                                  <title>模型定位点</title>
                                </circle>
                              ))}
                          </g>
                        ) : null,
                      )}
                    </svg>
                  )}
                  {qaFocus.length > 0 && (
                    <svg
                      className="art-bbox qa-layer"
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                      aria-label="追问定位框（红色）"
                    >
                      {qaFocus.map((box, index) =>
                        box?.bbox ? (
                          <g key={`qa-${index}`}>
                            <rect
                              className="qa-box"
                              x={box.bbox[0]}
                              y={box.bbox[1]}
                              width={Math.max(1, box.bbox[2] - box.bbox[0])}
                              height={Math.max(1, box.bbox[3] - box.bbox[1])}
                              role="button"
                              tabIndex={0}
                              aria-label={`查看追问定位：${box.label}`}
                              onClick={focusQaBoxMessage}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  focusQaBoxMessage();
                                }
                              }}
                            >
                              <title>{box.label}</title>
                            </rect>
                            <text
                              className="qa-box-label"
                              x={box.bbox[0] + 8}
                              y={box.bbox[1] + 28}
                            >
                              问{index + 1}
                            </text>
                          </g>
                        ) : null,
                      )}
                    </svg>
                  )}
                </div>
                {displayReport &&
                  (displayReport.issues?.some((i) => i.bbox) ||
                    qaFocus.length > 0) && (
                  <p className="art-caption">
                    图中编号对应下方问题，白色圆点为模型定位点：点击问题卡片高亮，点击「放大定位」查看局部。
                    {qaFocus.length > 0 ? " 红色框来自追问回答。" : ""}
                  </p>
                )}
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
                    {viewingReport &&
                      viewingReport.diagnosis_id !==
                        active.diagnosis.diagnosis_id && (
                        <div className="history-banner">
                          <span>
                            正在查看历史报告 ·{" "}
                            {formatDate(viewingReport.created_at)}
                          </span>
                          <button
                            className="plain"
                            type="button"
                            onClick={() => setViewingReport(null)}
                          >
                            返回最新
                          </button>
                        </div>
                      )}
                    <div
                      className="mobile-pane-tabs"
                      role="tablist"
                      aria-label="报告与追问"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={mobilePane === "report"}
                        className={
                          "mobile-pane-tab" +
                          (mobilePane === "report" ? " active" : "")
                        }
                        onClick={() => switchMobilePane("report")}
                      >
                        报告
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={mobilePane === "qa"}
                        className={
                          "mobile-pane-tab" +
                          (mobilePane === "qa" ? " active" : "")
                        }
                        onClick={() => switchMobilePane("qa")}
                      >
                        QA
                      </button>
                    </div>
                    <div
                      className={
                        "mobile-pane mobile-report-pane" +
                        (mobilePane === "report" ? " active" : "")
                      }
                    >
                      <Report
                        report={displayReport}
                        references={references}
                        onReference={setReference}
                        focusIssue={focusIssue}
                        onFocusIssue={setFocusIssue}
                        onOpenBbox={setBboxIssue}
                        onEditBbox={(issue, index) =>
                          setBboxEdit({ issue, index })
                        }
                        diagnoses={active.diagnoses || []}
                        currentId={active.diagnosis?.diagnosis_id}
                        onViewDiagnosis={viewDiagnosis}
                        onDeleteDiagnosis={setConfirmDelete}
                        onDeleteAllDiagnoses={() => setConfirmDeleteAll(true)}
                        onOpenQa={() => switchMobilePane("qa")}
                      />
                      {!viewingReport &&
                        active.diagnosis.mode_snapshot !== mode && (
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() => run(() => diagnose(active.id, ""))}
                          >
                            按当前模式重新诊断
                          </button>
                        )}
                    </div>
                    {displayReport && (
                      <div
                        className={
                          "mobile-pane mobile-qa-pane" +
                          (mobilePane === "qa" ? " active" : "")
                        }
                      >
                        <QaPanel
                          state={qaState}
                          question={qaQuestion}
                          onQuestion={setQaQuestion}
                          onAsk={askQa}
                          busy={qaBusy}
                          error={qaError}
                          focusMessageId={qaFocusMessageId}
                          pendingQuestion={qaPendingQuestion}
                          onFocus={(boxes, messageId) => {
                            setQaFocus(boxes || []);
                            setQaFocusMessageId(messageId || null);
                          }}
                          onStop={stopQa}
                          onRetry={() =>
                            setQaRetry((value) => value + 1)
                          }
                        />
                      </div>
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
                      {busy ? "诊断生成中…" : "生成诊断　↗"}
                    </button>
                  </>
                )}
              </>
            )}
          </section>
          <aside className="panel works-panel">
            <WorksHistory
              works={works}
              activeId={active?.id}
              busy={busy}
              onOpen={(id) => run(() => open(id))}
              onDelete={setConfirmWorkDelete}
            />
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
              ? "确认切换后，会询问是否重新生成当前作品的新报告。"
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
      {regenPrompt && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(event) => {
            event.preventDefault();
            setRegenPrompt(false);
          }}
          aria-labelledby="regen-title"
        >
          <h2 id="regen-title">检测到模式已更改</h2>
          <p>检测到模式已更改，是否重新生成诊断？</p>
          <p className="muted">
            当前报告：
            {modes[active?.diagnosis?.mode_snapshot] || "—"} → 新模式：
            {modes[mode] || mode}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button
              className="plain"
              type="button"
              disabled={busy}
              onClick={() => setRegenPrompt(false)}
            >
              暂不
            </button>
            <button
              className="primary"
              type="button"
              disabled={busy}
              onClick={regenerateAfterModeChange}
            >
              重新生成
            </button>
          </div>
        </dialog>
      )}
      {choosingTone && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.preventDefault();
            setChoosingTone(false);
          }}
          aria-labelledby="tone-title"
        >
          <h2 id="tone-title">选择措辞方式</h2>
          <p className="muted">
            {active?.diagnosis
              ? "确认切换后，将生成当前作品的新报告。"
              : "用于之后生成的诊断报告。"}
          </p>
          {error && <p role="alert">{error}</p>}
          {Object.entries(tones).map(([key, title]) => (
            <button
              disabled={busy}
              className="choice"
              key={key}
              onClick={() => run(() => chooseTone(key))}
            >
              <b>
                {title}
                {tone === key ? " · 当前" : ""}
              </b>
              <span>
                {key === "friendly"
                  ? "先看到完成度，用鼓励、具体、可执行的语气"
                  : "中性记录事实与差距，不添加鼓励语"}
              </span>
              <i>↗</i>
            </button>
          ))}
        </dialog>
      )}
      {worksOpen && (
        <dialog
          className="reference-dialog works-history-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.preventDefault();
            setWorksOpen(false);
          }}
          aria-labelledby="works-title"
        >
          <div className="reference-head">
            <div>
              <small className="eyebrow">WORKS HISTORY</small>
              <h2 id="works-title">
                作品历史 <span className="count">{works.length}</span>
              </h2>
            </div>
            <button
              className="plain"
              type="button"
              onClick={() => setWorksOpen(false)}
            >
              关闭
            </button>
          </div>
          <WorksHistory
            works={works}
            activeId={active?.id}
            busy={busy}
            showHeading={false}
            onOpen={(id) => {
              setWorksOpen(false);
              run(() => open(id));
            }}
            onDelete={setConfirmWorkDelete}
          />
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
            Creative Commons 授权作品；具体条款与署名见原帖，仅本地学习参考。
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
              {(benchmark.license || benchmark.author) && (
                <p className="muted benchmark-meta">
                  {benchmark.license}
                  {benchmark.author ? " · " + benchmark.author : ""}
                </p>
              )}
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
      {bboxIssue && active && (
        <BboxViewer
          imageUrl={active.image_url}
          issue={bboxIssue}
          onClose={() => setBboxIssue(null)}
        />
      )}
      {bboxEdit && active && (
        <BboxEditor
          imageUrl={active.image_url}
          issue={bboxEdit.issue}
          onClose={() => setBboxEdit(null)}
          onSave={async (bbox) => {
            const target = viewingReport || active.diagnosis;
            const updated = await api(
              `diagnoses/${target.diagnosis_id}/issues/${bboxEdit.index}/bbox`,
              patch({ bbox }),
            );
            if (viewingReport) setViewingReport(updated);
            else setActive({ ...active, diagnosis: updated });
            setBboxEdit(null);
          }}
        />
      )}
      {confirmWorkDelete && (
        <dialog
          className="delete-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setConfirmWorkDelete(null);
          }}
          aria-labelledby="delete-work-title"
        >
          <h2 id="delete-work-title">删除作品</h2>
          <p>
            删除后无法恢复。将永久删除这件作品、它的图片、全部诊断记录和追问记录。
          </p>
          <p className="muted">
            {confirmWorkDelete.title ||
              confirmWorkDelete.goal_text ||
              serial(confirmWorkDelete.id)}
            <br />
            {serial(confirmWorkDelete.id)}
          </p>
          <p className="muted">
            如果它有修订稿，修订稿会保留，但会解除与这件作品的关联。
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button
              className="plain"
              type="button"
              disabled={busy}
              onClick={() => setConfirmWorkDelete(null)}
            >
              取消
            </button>
            <button
              className="primary danger"
              type="button"
              disabled={busy}
              onClick={removeWork}
            >
              {busy ? "删除中…" : "确认删除作品"}
            </button>
          </div>
        </dialog>
      )}
      {confirmDelete && (
        <dialog
          className="delete-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setConfirmDelete(null);
          }}
          aria-labelledby="delete-title"
        >
          <h2 id="delete-title">删除诊断记录</h2>
          <p>删除后无法恢复；如果删除的是当前报告，会自动打开上一条记录。</p>
          <p className="muted">
            {modes[confirmDelete.mode_snapshot] ||
              confirmDelete.mode_snapshot}{" "}
            · {formatDate(confirmDelete.created_at)}
            <br />
            {confirmDelete.id}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button
              className="plain"
              type="button"
              disabled={busy}
              onClick={() => setConfirmDelete(null)}
            >
              取消
            </button>
            <button
              className="primary danger"
              type="button"
              disabled={busy}
              onClick={removeDiagnosis}
            >
              {busy ? "删除中…" : "确认删除"}
            </button>
          </div>
        </dialog>
      )}
      {confirmDeleteAll && (
        <dialog
          className="delete-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setConfirmDeleteAll(false);
          }}
          aria-labelledby="delete-all-title"
        >
          <h2 id="delete-all-title">清空全部诊断记录</h2>
          <p>
            将删除当前作品的全部 {active?.diagnoses?.length || 0} 条诊断记录，
            并从作品历史隐藏；删除后无法恢复。
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button
              className="plain"
              type="button"
              disabled={busy}
              onClick={() => setConfirmDeleteAll(false)}
            >
              取消
            </button>
            <button
              className="primary danger"
              type="button"
              disabled={busy}
              onClick={removeAllDiagnoses}
            >
              {busy ? "删除中…" : "确认清空"}
            </button>
          </div>
        </dialog>
      )}
      {diagnosing && (
        <div className="diagnose-loading" role="status" aria-live="polite">
          <div className="diagnose-loading-card">
            <div className="diagnose-art">
              <svg viewBox="0 0 200 200" aria-hidden="true">
                <circle
                  className="loading-ring-base"
                  cx="100"
                  cy="100"
                  r="82"
                />
                <circle
                  className="loading-ring"
                  cx="100"
                  cy="100"
                  r="82"
                  style={{
                    strokeDashoffset: 515 - (515 * diagnoseProgress) / 100,
                  }}
                />
                <path
                  className="leaf-outline"
                  d="M100 42c-34 14-52 45-36 73 9 16 22 25 36 31 14-6 27-15 36-31 16-28-2-59-36-73Z"
                />
                <path
                  className="leaf-vein"
                  d="M100 58v72M100 82c-13-2-24-8-31-17M100 106c13-2 24-8 31-17"
                />
              </svg>
              <span className="loading-percent">
                {Math.round(diagnoseProgress)}%
              </span>
            </div>
            <h3>正在生成诊断</h3>
            <p>正在读取画面、检索资料卡并生成报告，通常需要 20–60 秒。</p>
            <div className="loading-bar">
              <i style={{ width: `${diagnoseProgress}%` }} />
            </div>
            <small>
              已等待 {diagnoseSeconds}s · 请勿关闭页面
            </small>
          </div>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
