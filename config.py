import os
import sys
from pathlib import Path
import numpy as np
from sklearn.base import BaseEstimator, TransformerMixin

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"
FIGURES_DIR = BASE_DIR / "Hình"
TABLES_DIR = BASE_DIR / "Bảng"

BUNDLE_PATH = BASE_DIR / "ecommerce_ml_production_bundle.joblib"
CLEAN_DATA_PATH = BASE_DIR / "online_shoppers_cleaned.csv"
RAW_DATA_PATH = BASE_DIR / "online_shoppers_intention.csv"


def _resolve_table(filename: str) -> Path:
    in_sub = TABLES_DIR / filename
    return in_sub if in_sub.exists() else BASE_DIR / filename


CSV_TABLES = {
    "bench_6": _resolve_table("Bang_4_1_Benchmark_6_Mo_Hinh.csv"),
    "ablation_imb": _resolve_table("Bang_4_2_Ablation_Study_Imbalance.csv"),
    "tuning": _resolve_table("Bang_4_3_Ket_Qua_Truoc_Sau_Tuning.csv"),
    "odds_52": _resolve_table("Bang_4_4_He_So_Hoi_Quy_Odds_Ratio_52_Features.csv"),
    "perm_champ": _resolve_table("Bang_4_5_Permutation_Importance_Champion.csv"),
    "pv_ablation": _resolve_table("Bang_4_6_PageValues_Ablation_Realtime.csv"),
    "perm_early": _resolve_table("Bang_4_7_EarlySession_Permutation_Importance.csv"),
    "roi_uniform": _resolve_table("Bang_5_1_Mo_Phong_Loi_Nhuan_ROI_Kinh_Doanh.csv"),
    "tiers": _resolve_table("Bang_5_2_Phan_Tang_Khach_Hang_Thuc_Chien.csv"),
    "anti_cannib": _resolve_table("Bang_5_3_Anti_Cannibalization_ROI.csv"),
    "aeon_poc": _resolve_table("Bang_5_4_AEON_Eshop_PoC_Simulation.csv"),
}

SERVER_CONFIG = {
    "host": os.getenv("APP_HOST", "127.0.0.1"),
    "port": int(os.getenv("APP_PORT", "8000")),
}

SPLIT_CONFIG = {
    "test_size": 0.20,
    "random_state": 42,
}

BIZ_DEFAULTS = {
    "aov_usd": 120.0,
    "gross_margin": 0.35,
    "uniform_uplift": 0.30,
    "promo_cost_usd": 3.5,
    "tier_hot_th": 0.65,
    "tier_warm_th": 0.35,
    "uplift_hot_discount": 0.08,
    "uplift_warm_promo": 0.35,
    "uplift_cold_promo": 0.05,
    "cross_sell_lift_hot": 0.05,
    "ux_cost_hot_usd": 0.25,
    "aeon_warm_voucher_vnd": 30000,
    "aeon_default_cart_vnd": 350000,
    "sensitivity_aov_grid": [80, 100, 120, 150, 180],
    "sensitivity_cost_grid": [2.0, 3.0, 3.5, 4.5, 6.0],
}

NUM_COLS = [
    "Administrative", "Administrative_Duration",
    "Informational", "Informational_Duration",
    "ProductRelated", "ProductRelated_Duration",
    "BounceRates", "ExitRates", "PageValues", "SpecialDay",
]
NOMINAL_COLS = [
    "Month", "OperatingSystems", "Browser", "Region", "TrafficType", "VisitorType"
]
BIN_COLS = ["Weekend"]
CAT_COLS = NOMINAL_COLS + BIN_COLS

AEON_PRESETS = [
    {
        "id": "aeon_1",
        "tag": "Kịch bản PoC #01 • Cuối phiên",
        "title": "Khách mới săn Deal Black Friday T11",
        "subtitle": "Đã xem giỏ hàng, PageValues cao (28.5) — Kích hoạt Stage 2",
        "cart_vnd": 480000,
        "session": {
            "Administrative": 4, "Administrative_Duration": 125.0,
            "Informational": 1, "Informational_Duration": 30.0,
            "ProductRelated": 35, "ProductRelated_Duration": 1420.0,
            "BounceRates": 0.003, "ExitRates": 0.014,
            "PageValues": 28.5, "SpecialDay": 0.0,
            "Month": "Nov", "OperatingSystems": 2, "Browser": 2,
            "Region": 1, "TrafficType": 2, "VisitorType": "New_Visitor", "Weekend": 1,
        },
    },
    {
        "id": "aeon_2",
        "tag": "Kịch bản PoC #02 • Đầu phiên (PV = 0)",
        "title": "Khách cũ dịp T11 đang lưỡng lự ở trang sản phẩm",
        "subtitle": "Chưa vào giỏ (PageValues = 0), xem 32 SP — Kích hoạt Stage 1 Calibrated",
        "cart_vnd": 350000,
        "session": {
            "Administrative": 3, "Administrative_Duration": 85.0,
            "Informational": 1, "Informational_Duration": 25.0,
            "ProductRelated": 32, "ProductRelated_Duration": 1350.0,
            "BounceRates": 0.005, "ExitRates": 0.018,
            "PageValues": 0.0, "SpecialDay": 0.0,
            "Month": "Nov", "OperatingSystems": 2, "Browser": 2,
            "Region": 1, "TrafficType": 2, "VisitorType": "Returning_Visitor", "Weekend": 1,
        },
    },
    {
        "id": "aeon_3",
        "tag": "Kịch bản PoC #03 • Giữa phiên",
        "title": "Khách mới xem nhiều mặt hàng thiết yếu",
        "subtitle": "PageValues trung bình (8.5), đang cân nhắc phí ship — Mục tiêu ROI",
        "cart_vnd": 320000,
        "session": {
            "Administrative": 2, "Administrative_Duration": 55.0,
            "Informational": 0, "Informational_Duration": 0.0,
            "ProductRelated": 22, "ProductRelated_Duration": 780.0,
            "BounceRates": 0.012, "ExitRates": 0.028,
            "PageValues": 8.5, "SpecialDay": 0.0,
            "Month": "Oct", "OperatingSystems": 2, "Browser": 2,
            "Region": 3, "TrafficType": 2, "VisitorType": "New_Visitor", "Weekend": 0,
        },
    },
    {
        "id": "aeon_4",
        "tag": "Kịch bản PoC #04 • Đầu phiên thoát nhanh",
        "title": "Khách vào xem lướt 2 trang rồi sắp rời web",
        "subtitle": "BounceRates (0.14) & ExitRates (0.165) cao — Cắt chi phí quảng cáo",
        "cart_vnd": 0,
        "session": {
            "Administrative": 0, "Administrative_Duration": 0.0,
            "Informational": 0, "Informational_Duration": 0.0,
            "ProductRelated": 2, "ProductRelated_Duration": 30.0,
            "BounceRates": 0.140, "ExitRates": 0.165,
            "PageValues": 0.0, "SpecialDay": 0.4,
            "Month": "May", "OperatingSystems": 1, "Browser": 1,
            "Region": 1, "TrafficType": 3, "VisitorType": "Returning_Visitor", "Weekend": 0,
        },
    },
]


class QuantileWinsorizer(BaseEstimator, TransformerMixin):
    """Giới hạn ngoại lai đuôi phải (Winsorization) với ngưỡng phân vị học CHỈ trên tập Train."""
    def __init__(self, col_indices=None, upper_q=0.99, lower_val=0.0):
        self.col_indices = col_indices
        self.upper_q = upper_q
        self.lower_val = lower_val

    def fit(self, X, y=None):
        arr = np.asarray(X, dtype=float)
        idxs = self.col_indices if self.col_indices is not None else list(range(arr.shape[1]))
        self.upper_bounds_ = {i: float(np.quantile(arr[:, i], self.upper_q)) for i in idxs}
        return self

    def transform(self, X):
        arr = np.asarray(X, dtype=float).copy()
        for i, ub in self.upper_bounds_.items():
            arr[:, i] = np.clip(arr[:, i], a_min=self.lower_val, a_max=ub)
        return arr


class RareCategoryGrouper(BaseEstimator, TransformerMixin):
    """Gom các mức phân loại hiếm (< min_freq trên tập Train) vào nhóm 'Other'."""
    def __init__(self, group_indices=None, min_freq=0.01, other_label="Other"):
        self.group_indices = group_indices
        self.min_freq = min_freq
        self.other_label = other_label

    def fit(self, X, y=None):
        arr = np.asarray(X, dtype=object)
        idxs = self.group_indices if self.group_indices is not None else []
        self.frequent_cats_ = {}
        n = arr.shape[0]
        for i in idxs:
            vals, counts = np.unique(arr[:, i].astype(str), return_counts=True)
            self.frequent_cats_[i] = set(vals[counts / n >= self.min_freq].tolist())
        return self

    def transform(self, X):
        arr = np.asarray(X, dtype=object).copy()
        for i in range(arr.shape[1]):
            col_str = np.array([str(v) for v in arr[:, i]], dtype=object)
            if i in self.frequent_cats_:
                keep = self.frequent_cats_[i]
                col_str = np.array([v if v in keep else self.other_label for v in col_str], dtype=object)
            arr[:, i] = col_str
        return arr


class BinaryIntCaster(BaseEstimator, TransformerMixin):
    """Chuyển đổi cột nhị phân ('0'/'1') sau SMOTENC về dạng số 0.0/1.0."""
    def fit(self, X, y=None):
        return self

    def transform(self, X):
        return np.asarray(X, dtype=str).astype(int).astype(float)


def register_pickle_classes() -> None:
    """Đảm bảo joblib.load tìm thấy các Custom Transformer dù chạy bằng python hay uvicorn."""
    main_mod = sys.modules.get("__main__")
    if main_mod is not None:
        for cls in (QuantileWinsorizer, RareCategoryGrouper, BinaryIntCaster):
            if not hasattr(main_mod, cls.__name__):
                setattr(main_mod, cls.__name__, cls)
