"""GET /api/questions: bộ câu hỏi đánh giá (eval/questions.csv) kèm kết quả truy xuất từng câu.

Kết quả đọc từ eval/results/eval_latest.xlsx (do `python -m rag.evaluation.run_eval` sinh ra),
nên tab "Câu hỏi" trên giao diện không phải chạy lại đánh giá. Chưa có file kết quả thì vẫn trả
về danh sách câu hỏi, chỉ thiếu phần metrics.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException

from rag.config import resolve_path
from rag.evaluation.run_eval import load_questions
from rag.pipeline import RAGPipeline

logger = logging.getLogger(__name__)

LATEST_FILE = "eval_latest.xlsx"
METRIC_COLS = ("precision@3", "recall@3", "hit@3", "mrr", "ndcg@3")


def _records(df: pd.DataFrame) -> list[dict[str, Any]]:
    """DataFrame -> list dict, NaN đổi thành None để trả JSON hợp lệ."""
    return df.astype(object).where(df.notna(), None).to_dict("records")


def read_eval_sheets(path: Path) -> dict[str, pd.DataFrame]:
    if not path.exists():
        return {}
    try:
        return pd.read_excel(path, sheet_name=None)
    except Exception as exc:  # file đang mở trong Excel / hỏng: vẫn hiển thị câu hỏi
        logger.warning("Không đọc được %s: %s", path, exc)
        return {}


def group_results(per_query: pd.DataFrame | None) -> dict[str, list[dict[str, Any]]]:
    """{id câu hỏi: [{strategy, mode, metrics..., top}, ...]}; cột top{k} đổi tên thành 'top'."""
    if per_query is None or per_query.empty:
        return {}
    top_col = next((c for c in per_query.columns if c.startswith("top")), None)
    cols = ["strategy", "mode", *[c for c in METRIC_COLS if c in per_query.columns]]
    if top_col:
        cols.append(top_col)
    return {str(qid): _records(g[cols].rename(columns={top_col: "top"}))
            for qid, g in per_query.groupby("id")}


def group_answers(answers: pd.DataFrame | None) -> dict[str, dict[str, Any]]:
    """Câu trả lời LLM đã sinh khi chạy run_eval --with-llm (bỏ các dòng lỗi)."""
    if answers is None or answers.empty:
        return {}
    ok = answers[~answers["answer"].fillna("").astype(str).str.startswith("LỖI")]
    return {str(r["id"]): {"strategy": r["strategy"], "answer": r["answer"]} for r in _records(ok)}


def questions_payload(cfg: dict[str, Any]) -> dict[str, Any]:
    questions = load_questions(cfg)
    path = resolve_path(cfg["paths"]["eval_results_dir"]) / LATEST_FILE
    sheets = read_eval_sheets(path)
    results = group_results(sheets.get("per_query"))
    answers = group_answers(sheets.get("answers"))
    rows = [{**q, "results": results.get(q["id"], []), "llm_answer": answers.get(q["id"])}
            for q in questions.to_dict("records")]
    r = cfg.get("retrieval", {})
    return {
        "questions": rows,
        "eval_file": path.name if sheets else None,
        "eval_time": datetime.fromtimestamp(path.stat().st_mtime).isoformat(timespec="minutes") if sheets else None,
        "k": cfg.get("evaluation", {}).get("k", 3),
        "default_strategy": r.get("default_strategy"),
        "default_mode": r.get("default_mode", "hybrid"),
    }


def create_questions_router(get_pipe: Callable[[], RAGPipeline]) -> APIRouter:
    router = APIRouter(prefix="/api")

    @router.get("/questions")
    def list_questions() -> dict[str, Any]:
        try:
            return questions_payload(get_pipe().cfg)
        except (FileNotFoundError, ValueError) as exc:
            raise HTTPException(404, f"Không đọc được bộ câu hỏi: {exc}") from exc

    return router
