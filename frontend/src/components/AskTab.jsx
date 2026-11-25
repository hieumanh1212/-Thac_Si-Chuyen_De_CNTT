import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { api, searchParams } from "../api.js";
import ChunkCard from "./ChunkCard.jsx";
import { MODE_INFO, MODE_LABELS, STRATEGY_INFO } from "./Sidebar.jsx";

const MODE_TECH = { hybrid: "BM25 + FAISS → RRF", bm25: "BM25", faiss: "FAISS" };

function scopeText(settings, info) {
  if (!settings.sources.length) return { value: "Tất cả tài liệu", sub: `${info.sources.length} bài` };
  const picked = info.sources.filter((s) => settings.sources.includes(s.file));
  return { value: `${picked.length} tài liệu`, sub: picked.map((s) => s.short_ref.split(",")[0]).join(", ") };
}

function llmState(settings, llm) {
  if (!settings.useLlm) return { tone: "off", value: "Tắt", sub: "Chỉ hiển thị đoạn tìm được" };
  if (!llm.ready) return { tone: "warn", value: "Chưa có key", sub: "Chỉ hiển thị đoạn tìm được" };
  return { tone: "ok", value: "Bật", sub: llm.model };
}

function FlowItem({ n, label, value, sub, tone = "" }) {
  return (
    <div className={`flow-item ${tone}`} title={sub ? `${value} · ${sub}` : value}>
      <span className="flow-label">{n && <span className="flow-num">{n}</span>}{label}</span>
      <b className="flow-value">{value}</b>
      {sub && <span className="flow-sub">{sub}</span>}
    </div>
  );
}

// Tóm tắt cấu hình theo đúng thứ tự pipeline; số bước khớp với thanh bên trái
function SettingsSummary({ settings, info }) {
  const scope = scopeText(settings, info);
  const llm = llmState(settings, info.llm);
  const nChunks = info.n_chunks?.[settings.strategy];
  const arrow = <span className="flow-arrow" aria-hidden="true">→</span>;
  return (
    <div className="flow">
      <div className="flow-head">
        <span>Câu hỏi sẽ được xử lý như sau</span>
        <span className="muted small">Thay đổi ở thanh bên trái</span>
      </div>
      <div className="flow-row">
        <FlowItem n={1} label="Chunking" value={STRATEGY_INFO[settings.strategy]?.label ?? settings.strategy}
          sub={nChunks != null ? `${nChunks} đoạn` : ""} />
        {arrow}
        <FlowItem n={2} label="Tìm kiếm" value={MODE_INFO[settings.mode]?.label ?? settings.mode}
          sub={MODE_TECH[settings.mode]} />
        {arrow}
        <FlowItem n={3} label="Top-K" value={`${settings.topK} đoạn`} sub="đưa vào context" />
        {arrow}
        <FlowItem n={4} label="Phạm vi" value={scope.value} sub={scope.sub} />
        {arrow}
        <FlowItem label="LLM" value={llm.value} sub={llm.sub} tone={llm.tone} />
      </div>
    </div>
  );
}

// Công tắc bật/tắt LLM đặt ngay cạnh nút Hỏi để không phải tìm trong sidebar
function LlmToggle({ checked, onToggle, llm }) {
  const status = llm.ready ? `${llm.provider} / ${llm.model}` : "Chưa có API key - chỉ hiển thị đoạn tìm được";
  return (
    <div className="llm-toggle">
      <label className="switch" title="Tắt để chỉ xem các đoạn tìm được">
        <input type="checkbox" checked={checked} onChange={(e) => onToggle(e.target.checked)} />
        <span className="slider" />
      </label>
      <span>Sinh câu trả lời bằng LLM</span>
      <span className={llm.ready ? "llm-status ok" : "llm-status warn"} title={status}>
        <span className="dot" />
        <span className="llm-model">{status}</span>
      </span>
    </div>
  );
}

const META_LABELS = {
  title: "Tiêu đề", authors: "Tác giả", year: "Năm", venue: "Nơi công bố", document_type: "Loại",
  doi_url: "DOI/URL", source_url: "URL", course: "Học phần",
};

function friendlyLlmError(msg) {
  if (/api_key|auth|credential|401|403/i.test(msg)) {
    return "Chưa cấu hình API key cho LLM (file backend/.env) nên chưa sinh được câu trả lời. "
      + "Bên dưới vẫn là kết quả truy xuất.";
  }
  return `Gọi LLM thất bại: ${msg}. Bên dưới vẫn là kết quả truy xuất.`;
}

function SourcesTable({ sources }) {
  const cols = Object.keys(META_LABELS).filter((k) => sources.some((s) => s.metadata[k]));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>File</th>{cols.map((c) => <th key={c}>{META_LABELS[c]}</th>)}<th>Trang / mục</th></tr>
        </thead>
        <tbody>
          {sources.map((s) => (
            <tr key={s.file}>
              <td>{s.file}</td>
              {cols.map((c) => {
                const v = s.metadata[c];
                const text = Array.isArray(v) ? v.join(", ") : String(v ?? "");
                return <td key={c}>{/^https?:\/\//.test(text) ? <a href={text} target="_blank" rel="noreferrer">{text}</a> : text}</td>;
              })}
              <td>{s.locations.join("; ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AskTab({ settings, info, onSettingsChange, preset }) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  // Điền sẵn câu hỏi được chọn ở tab "Câu hỏi"; người dùng tự bấm Hỏi (tránh tốn quota LLM ngoài ý muốn)
  useEffect(() => {
    if (!preset?.n) return;
    setQuestion(preset.text);
    setResult(null);
    setError("");
  }, [preset]);

  const submit = async () => {
    if (!question.trim()) {
      setError("Vui lòng nhập câu hỏi.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      setResult(await api.ask({ question: question.trim(), generate: settings.useLlm, ...searchParams(settings) }));
    } catch (e) {
      setError(e.message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const t = result?.timings_ms ?? {};
  return (
    <section>
      <SettingsSummary settings={settings} info={info} />
      <label className="field">
        <span>Câu hỏi</span>
        <textarea rows={3} value={question} placeholder="Ví dụ: Phương pháp A và B khác nhau như thế nào?"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit(); }} />
      </label>
      <div className="ask-bar">
        <button className="btn primary" onClick={submit} disabled={loading}>
          {loading ? (settings.useLlm ? "Đang tìm kiếm và sinh câu trả lời..." : "Đang tìm kiếm...") : "Hỏi"}
        </button>
        <span className="muted small">Ctrl + Enter để gửi</span>
        <LlmToggle checked={settings.useLlm} llm={info.llm}
          onToggle={(v) => onSettingsChange((s) => ({ ...s, useLlm: v }))} />
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {result && (
        <div className="result">
          {result.llm_error && <div className="alert alert-warn">{friendlyLlmError(result.llm_error)}</div>}

          {result.answer && (
            <>
              <h3>Câu trả lời</h3>
              <div className="answer"><ReactMarkdown>{result.answer_rendered}</ReactMarkdown></div>
              <h3>Tài liệu đã sử dụng</h3>
              <SourcesTable sources={result.sources_used} />
            </>
          )}

          <div className="metrics">
            <div className="metric"><span>Thời gian tìm kiếm</span><b>{Math.round(t.retrieval_total ?? 0)} ms</b></div>
            <div className="metric"><span>Thời gian LLM</span><b>{t.llm ? `${(t.llm / 1000).toFixed(1)} s` : "-"}</b></div>
            <div className="metric"><span>Token context (ước lượng)</span><b>{result.context_tokens}</b></div>
          </div>
          <p className="muted small">
            Chiến lược chunking: <b>{result.strategy}</b> · Chế độ tìm kiếm: <b>{MODE_LABELS[result.mode]}</b>
          </p>

          <h3>Top-{result.contexts.length} đoạn truy xuất</h3>
          <p className="muted small">✅ = được LLM trích dẫn trong câu trả lời</p>
          {result.contexts.map((c, i) => <ChunkCard key={c.chunk_id} chunk={c} index={i + 1} />)}
        </div>
      )}
    </section>
  );
}
