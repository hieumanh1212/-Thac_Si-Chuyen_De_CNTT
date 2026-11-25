import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { api } from "../api.js";
import { MODE_INFO, STRATEGY_INFO } from "./Sidebar.jsx";

// Bộ câu hỏi đánh giá (eval/questions.csv) + kết quả truy xuất từng câu (eval_latest.xlsx).
// Mặc định mỗi câu chỉ hiện 1 dòng; bấm vào để xem phân tích và số liệu.

export const CASE_INFO = {
  thanh_cong: { icon: "✅", label: "Thành công" },
  khac_biet: { icon: "⚖️", label: "Khác biệt giữa chiến lược" },
  mot_phan: { icon: "◐", label: "Một phần" },
  that_bai: { icon: "❌", label: "Thất bại" },
};

const TYPE_GROUPS = [
  { key: "keyword", label: "Khớp từ khóa", desc: "dùng đúng thuật ngữ trong bài" },
  { key: "semantic", label: "Diễn đạt lại", desc: "không dùng thuật ngữ gốc" },
  { key: "synthesis", label: "Tổng hợp nhiều nguồn", desc: "so sánh / tổng hợp từ 2 bài trở lên" },
];

const STRATEGIES = ["fixed", "recursive", "semantic"];
const MODES = ["bm25", "faiss", "hybrid"];

const strategyLabel = (s) => STRATEGY_INFO[s]?.label ?? s;
const modeLabel = (m) => MODE_INFO[m]?.label ?? m;

// "2026-11-16T15:07" -> "15:07 16/11/2026"
const fmtTime = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(iso || "");
  return m ? `${m[4]} ${m[3]}/${m[2]}/${m[1]}` : iso;
};

// "a.pdf:3-4; b.pdf:7" -> "YOLOv7 tr.3-4 · YOLOv9 tr.7"
function groundTruthText(spec, refOf) {
  return spec.split(";").map((p) => p.trim()).filter(Boolean).map((p) => {
    const i = p.lastIndexOf(":");
    return i > 0 ? `${refOf(p.slice(0, i))} tr.${p.slice(i + 1)}` : refOf(p);
  }).join(" · ");
}

function ResultCell({ r, k, isDefault }) {
  if (!r) return <td className="rm-cell">-</td>;
  const hit = r[`hit@${k}`] > 0;
  const cls = `rm-cell ${hit ? "hit" : "miss"}${isDefault ? " default" : ""}`;
  return (
    <td className={cls} title={`Recall@${k} = ${Number(r[`recall@${k}`]).toFixed(2)}`}>
      {hit ? "✓" : "✗"}
    </td>
  );
}

// Bảng 3 chiến lược x 3 chế độ: ✓/✗ = có đoạn đúng trong Top-k hay không
function ResultMatrix({ results, k, defaults }) {
  const find = (s, m) => results.find((r) => r.strategy === s && r.mode === m);
  return (
    <table className="rm">
      <caption className="muted small">Top-{k} có đoạn đúng? (viền đỏ = mặc định)</caption>
      <thead>
        <tr><th />{MODES.map((m) => <th key={m}>{modeLabel(m)}</th>)}</tr>
      </thead>
      <tbody>
        {STRATEGIES.map((s) => (
          <tr key={s}>
            <th>{strategyLabel(s)}</th>
            {MODES.map((m) => (
              <ResultCell key={m} r={find(s, m)} k={k} isDefault={s === defaults.strategy && m === defaults.mode} />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ExtraInfo({ q, k, defaults, refOf }) {
  const top = q.results.find((r) => r.strategy === defaults.strategy && r.mode === defaults.mode)?.top;
  if (!q.answer_key && !top && !q.llm_answer) return null;
  return (
    <details className="q-extra">
      <summary>Đáp án tham khảo · Top-{k} · câu trả lời LLM</summary>
      {q.answer_key && <p><b>Đáp án tham khảo:</b> {q.answer_key}</p>}
      {top && <p><b>Top-{k} tìm được ({strategyLabel(defaults.strategy)} + {modeLabel(defaults.mode)}):</b>{" "}
        {groundTruthText(top.replaceAll("|", ";"), refOf)}</p>}
      {q.llm_answer && <div className="answer"><ReactMarkdown>{q.llm_answer.answer}</ReactMarkdown></div>}
    </details>
  );
}

function QuestionRow({ q, k, defaults, refOf, onAsk }) {
  const kase = CASE_INFO[q.case] ?? { icon: "•", label: q.case || "Chưa phân loại" };
  const ask = (e) => { e.preventDefault(); onAsk(q.query); };   // không đóng/mở dòng khi bấm nút
  return (
    <details className={`q-row case-${q.case}`}>
      <summary>
        <span className="q-id">{q.id}</span>
        <span className={`case-badge case-${q.case}`}>{kase.icon} {kase.label}</span>
        <span className="q-text">{q.query}</span>
        <button type="button" className="link-btn q-ask" onClick={ask} title="Điền câu hỏi sang tab Hỏi đáp">Hỏi →</button>
      </summary>
      <div className="q-body">
        <div className="q-main">
          {q.case_note && <p className="q-note">{q.case_note}</p>}
          <p className="muted small"><b>Ground truth:</b> {groundTruthText(q.ground_truth, refOf)}
            {q.gt_section ? ` (${q.gt_section})` : ""}</p>
          <ExtraInfo q={q} k={k} defaults={defaults} refOf={refOf} />
        </div>
        {q.results.length > 0 && <ResultMatrix results={q.results} k={k} defaults={defaults} />}
      </div>
    </details>
  );
}

function CaseFilter({ questions, value, onChange }) {
  const count = (key) => questions.filter((q) => q.case === key).length;
  return (
    <div className="chips">
      <button type="button" className={value ? "chip" : "chip selected"} onClick={() => onChange("")}>
        Tất cả ({questions.length})
      </button>
      {Object.entries(CASE_INFO).map(([key, c]) => (
        <button key={key} type="button" className={value === key ? "chip selected" : "chip"} onClick={() => onChange(key)}>
          {c.icon} {c.label} ({count(key)})
        </button>
      ))}
    </div>
  );
}

export default function QuestionsTab({ info, onAsk }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [caseFilter, setCaseFilter] = useState("");

  useEffect(() => {
    api.questions().then(setData).catch((e) => setError(e.message));
  }, []);

  const refOf = useMemo(() => {
    const map = Object.fromEntries((info?.sources ?? []).map((s) => [s.file, s.short_ref.split(",")[0]]));
    return (file) => map[file] ?? file;
  }, [info]);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <p className="muted">Đang tải bộ câu hỏi...</p>;

  const defaults = { strategy: data.default_strategy, mode: data.default_mode };
  const shown = data.questions.filter((q) => !caseFilter || q.case === caseFilter);
  const evalText = data.eval_file
    ? `Kết quả đánh giá lúc ${fmtTime(data.eval_time)}, phân loại theo cấu hình ${strategyLabel(defaults.strategy)} + ${modeLabel(defaults.mode)}. Bấm vào câu hỏi để xem phân tích.`
    : "Chưa có kết quả đánh giá - chạy python -m rag.evaluation.run_eval trong thư mục backend.";

  return (
    <section>
      <p className="muted small q-intro">{evalText}</p>
      <CaseFilter questions={data.questions} value={caseFilter} onChange={setCaseFilter} />

      {TYPE_GROUPS.map((g) => {
        const items = shown.filter((q) => q.type === g.key);
        return items.length > 0 && (
          <div key={g.key} className="q-group">
            <h3>{g.label} <span className="muted small">· {g.desc}</span></h3>
            {items.map((q) => <QuestionRow key={q.id} q={q} k={data.k} defaults={defaults} refOf={refOf} onAsk={onAsk} />)}
          </div>
        );
      })}
      {shown.length === 0 && <p className="muted">Không có câu hỏi nào thuộc trường hợp này.</p>}
    </section>
  );
}
