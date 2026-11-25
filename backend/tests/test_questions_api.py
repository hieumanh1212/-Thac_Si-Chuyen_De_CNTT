"""Test GET /api/questions: đọc questions.csv + eval_latest.xlsx (dùng thư mục tạm)."""

import pandas as pd
import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from api.main import create_app  # noqa: E402
from tests.test_api import FakePipe  # noqa: E402


@pytest.fixture
def setup(tmp_path):
    pipe = FakePipe()
    pipe.cfg["paths"] = {"eval_questions": str(tmp_path / "questions.csv"),
                         "eval_results_dir": str(tmp_path / "results")}
    pd.DataFrame([
        {"id": "Q01", "query": "Hive là gì?", "type": "keyword", "ground_truth": "a.pdf:20",
         "case": "thanh_cong", "case_note": "Đúng trang"},
        {"id": "Q02", "query": "Pig là gì?", "type": "semantic", "ground_truth": "a.pdf:22",
         "case": "that_bai", "case_note": "Sai trang"},
    ]).to_csv(tmp_path / "questions.csv", index=False, encoding="utf-8-sig")
    with TestClient(create_app(pipe)) as c:
        yield c, tmp_path


def test_questions_without_eval_results(setup):
    c, _ = setup
    data = c.get("/api/questions").json()
    assert [q["id"] for q in data["questions"]] == ["Q01", "Q02"]
    assert data["questions"][0]["case"] == "thanh_cong"
    assert data["questions"][0]["results"] == [] and data["eval_file"] is None


def test_questions_with_eval_results(setup):
    c, tmp = setup
    (tmp / "results").mkdir()
    per_query = pd.DataFrame([
        {"id": "Q01", "strategy": "recursive", "mode": "hybrid", "precision@3": 0.33, "recall@3": 1.0,
         "hit@3": 1.0, "mrr": 1.0, "ndcg@3": 1.0, "top3": "a.pdf:20"},
        {"id": "Q02", "strategy": "recursive", "mode": "hybrid", "precision@3": 0.0, "recall@3": 0.0,
         "hit@3": 0.0, "mrr": 0.0, "ndcg@3": 0.0, "top3": "a.pdf:5"},
    ])
    answers = pd.DataFrame([{"id": "Q01", "strategy": "recursive", "answer": "Hive là kho dữ liệu [1]."},
                            {"id": "Q02", "strategy": "recursive", "answer": "LỖI: hết quota"}])
    with pd.ExcelWriter(tmp / "results" / "eval_latest.xlsx", engine="openpyxl") as w:
        per_query.to_excel(w, sheet_name="per_query", index=False)
        answers.to_excel(w, sheet_name="answers", index=False)

    data = c.get("/api/questions").json()
    q1, q2 = data["questions"]
    assert data["eval_file"] == "eval_latest.xlsx"
    assert q1["results"][0]["top"] == "a.pdf:20" and q1["results"][0]["hit@3"] == 1.0
    assert q1["llm_answer"]["answer"].startswith("Hive")
    assert q2["llm_answer"] is None          # dòng "LỖI" bị bỏ qua
