import importlib.util
import subprocess
import sys
import threading
import webbrowser
from pathlib import Path
from typing import Any, Dict, Optional

REQUIRED_MODULES = (
    ("numpy", "numpy"),
    ("pandas", "pandas"),
    ("sklearn", "scikit-learn"),
    ("imblearn", "imbalanced-learn"),
    ("joblib", "joblib"),
    ("fastapi", "fastapi"),
    ("uvicorn", "uvicorn"),
    ("pydantic", "pydantic"),
)


def ensure_runtime_dependencies() -> None:
    """Tự động kiểm tra và cài đặt các thư viện còn thiếu từ requirements.txt trước khi khởi chạy Web."""
    missing = [pkg for mod, pkg in REQUIRED_MODULES if importlib.util.find_spec(mod) is None]
    if not missing:
        return

    base_dir = Path(__file__).resolve().parent
    req_file = base_dir / "requirements.txt"
    print(f"[SmartConvert ML] Phát hiện thiếu thư viện ({', '.join(missing)}). Đang tự động cài đặt...")

    target_args = ["-r", str(req_file)] if req_file.exists() else list(missing)
    install_cmd = [sys.executable, "-m", "pip", "install", "--disable-pip-version-check", *target_args]
    res = subprocess.run(install_cmd, check=False, shell=False)
    if res.returncode != 0:
        user_cmd = [sys.executable, "-m", "pip", "install", "--user", "--disable-pip-version-check", *target_args]
        subprocess.run(user_cmd, check=True, shell=False)
    print("[SmartConvert ML] Cài đặt thư viện hoàn tất.\n")


ensure_runtime_dependencies()

import uvicorn
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from config import FIGURES_DIR, SERVER_CONFIG, WEB_DIR, register_pickle_classes
from inference_service import InferenceEngine

register_pickle_classes()

app = FastAPI(
    title="SmartConvert ML — Hệ thống Dự báo Chuyển đổi & Phân bổ Tiếp thị",
    version="2.0.0",
)

engine = InferenceEngine()

if FIGURES_DIR.exists():
    app.mount("/figures", StaticFiles(directory=str(FIGURES_DIR)), name="figures")
app.mount("/static", StaticFiles(directory=str(WEB_DIR)), name="static")


class SinglePredictRequest(BaseModel):
    session: Dict[str, Any]
    cart_vnd: Optional[float] = None
    th_warm: Optional[float] = None
    th_hot: Optional[float] = None


class RoiSimulateRequest(BaseModel):
    aov_usd: float = 120.0
    gross_margin: float = 0.35
    promo_cost_usd: float = 3.5
    uplift_warm_promo: float = 0.35
    uniform_uplift: float = 0.30
    theta_binary: float = 0.40
    tier_warm_th: float = 0.35
    tier_hot_th: float = 0.65


class BatchScoreRequest(BaseModel):
    mode: str = "sample_test"
    csv_text: Optional[str] = None


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(str(WEB_DIR / "index.html"))


@app.get("/api/overview")
def api_overview() -> Dict[str, Any]:
    return engine.get_overview_payload()


@app.post("/api/predict")
def api_predict(req: SinglePredictRequest) -> Dict[str, Any]:
    return engine.predict_single(
        session=req.session,
        cart_vnd=req.cart_vnd,
        th_warm=req.th_warm,
        th_hot=req.th_hot,
    )


@app.post("/api/simulate-roi")
def api_simulate_roi(req: RoiSimulateRequest) -> Dict[str, Any]:
    return engine.simulate_roi(req.model_dump())


@app.post("/api/batch-score")
def api_batch_score(req: BatchScoreRequest) -> Dict[str, Any]:
    return engine.score_batch(mode=req.mode, csv_text=req.csv_text)


if __name__ == "__main__":
    host = SERVER_CONFIG["host"]
    port = SERVER_CONFIG["port"]
    url = f"http://{host}:{port}"

    if "--check-only" in sys.argv:
        print(f"[SmartConvert ML] Kiểm tra sẵn sàng hoàn tất ({engine.load_ms} ms) — URL cấu hình: {url}")
        sys.exit(0)

    if "--no-browser" not in sys.argv:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()

    print(f"\n[SmartConvert ML] Đã nạp thành công gói .joblib ({engine.load_ms} ms)")
    print(f"[SmartConvert ML] Mở giao diện tại: {url}\n")
    uvicorn.run(app, host=host, port=port, log_level="info")
