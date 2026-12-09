import io
import time
from typing import Any, Dict, List, Optional

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import calibration_curve
from sklearn.metrics import (
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_curve,
)
from sklearn.model_selection import train_test_split

from config import (
    AEON_PRESETS,
    BIN_COLS,
    BIZ_DEFAULTS,
    BUNDLE_PATH,
    CAT_COLS,
    CLEAN_DATA_PATH,
    CSV_TABLES,
    NOMINAL_COLS,
    NUM_COLS,
    RAW_DATA_PATH,
    SPLIT_CONFIG,
    register_pickle_classes,
)


class InferenceEngine:
    """Tầng dịch vụ nạp trực tiếp gói .joblib và bảng .csv chuẩn hóa từ dự án."""

    def __init__(self) -> None:
        t0 = time.perf_counter()
        register_pickle_classes()
        self.bundle: Dict[str, Any] = joblib.load(BUNDLE_PATH)

        self.champion_name: str = self.bundle["champion_name"]
        self.champion_pipe = self.bundle["champion_pipeline"]
        self.early_pipe = self.bundle["early_session_pipeline"]
        self.lr_pipe = self.bundle["logistic_whitebox_pipeline"]

        # Tối ưu tốc độ suy luận thời gian thực trên RAM: tắt overhead đa luồng n_jobs=-1 khi chấm lẻ 1 dòng (<15ms thay vì ~850ms)
        if hasattr(self.champion_pipe.named_steps.get("clf"), "n_jobs"):
            self.champion_pipe.named_steps["clf"].n_jobs = 1
        if hasattr(self.early_pipe, "calibrated_classifiers_"):
            for cc in self.early_pipe.calibrated_classifiers_:
                est = getattr(cc, "estimator", None)
                if est is not None and hasattr(est, "named_steps") and hasattr(est.named_steps.get("clf"), "n_jobs"):
                    est.named_steps["clf"].n_jobs = 1

        self.raw_cols: List[str] = list(self.bundle["raw_input_columns"])
        self.early_cols: List[str] = list(self.bundle["early_input_columns"])
        self.opt_th_f1: float = float(self.bundle.get("optimal_threshold_f1_oof", 0.51))
        self.opt_th_profit: float = float(self.bundle.get("optimal_threshold_profit_oof", 0.40))
        self.tier_thresholds: Dict[str, float] = dict(
            self.bundle.get("tier_thresholds", {"warm": BIZ_DEFAULTS["tier_warm_th"], "hot": BIZ_DEFAULTS["tier_hot_th"]})
        )

        # Trích xuất danh sách 52 tên đặc trưng và hệ số hồi quy từ Logistic White-box trong .joblib
        post_key = "post_step" if "post_step" in self.lr_pipe.named_steps else "post_smote"
        ohe_step = self.lr_pipe.named_steps[post_key].named_transformers_["ohe"]
        ohe_names = list(ohe_step.get_feature_names_out(NOMINAL_COLS))
        self.feature_names_52: List[str] = NUM_COLS + BIN_COLS + ohe_names
        self.lr_coefs: np.ndarray = np.asarray(self.lr_pipe.named_steps["clf"].coef_[0], dtype=float)
        self.lr_intercept: float = float(self.lr_pipe.named_steps["clf"].intercept_[0])

        # Nạp tập dữ liệu sạch & tái tạo chính xác tập Test độc lập (n = 2,441) để tính sống đường cong ROI/PR/ROC
        self.df_clean = pd.read_csv(CLEAN_DATA_PATH)
        self.raw_total_rows = int(pd.read_csv(RAW_DATA_PATH, usecols=["Revenue"]).shape[0]) if RAW_DATA_PATH.exists() else 12330

        X_all = self.df_clean[self.raw_cols].copy()
        for c in CAT_COLS:
            X_all[c] = X_all[c].astype(str)
        y_all = self.df_clean["Revenue"].astype(int)

        _, self.X_test, _, self.y_test = train_test_split(
            X_all,
            y_all,
            test_size=SPLIT_CONFIG["test_size"],
            random_state=SPLIT_CONFIG["random_state"],
            stratify=y_all,
        )
        self.y_test_arr: np.ndarray = self.y_test.to_numpy(dtype=int)
        self.test_prob_champ: np.ndarray = self.champion_pipe.predict_proba(self.X_test)[:, 1]
        self.test_prob_lr: np.ndarray = self.lr_pipe.predict_proba(self.X_test)[:, 1]
        self.test_prob_early: np.ndarray = self.early_pipe.predict_proba(self.X_test[self.early_cols])[:, 1]

        self.tables: Dict[str, List[Dict[str, Any]]] = {}
        for key, path in CSV_TABLES.items():
            if path.exists():
                df_t = pd.read_csv(path)
                self.tables[key] = df_t.where(pd.notnull(df_t), None).to_dict(orient="records")
            else:
                self.tables[key] = []

        self.load_ms: int = int(round((time.perf_counter() - t0) * 1000))

    @staticmethod
    def _clean_categorical_value(col: str, val: Any) -> str:
        if val is None or (isinstance(val, float) and np.isnan(val)):
            return "0" if col == "Weekend" else "Other"
        s = str(val).strip()
        if col == "Weekend":
            return "1" if s.lower() in ("1", "1.0", "true", "yes") else "0"
        if col in ("OperatingSystems", "Browser", "Region", "TrafficType"):
            try:
                return str(int(float(s)))
            except ValueError:
                return s
        return s

    def _prepare_dataframe(self, records: List[Dict[str, Any]]) -> pd.DataFrame:
        df = pd.DataFrame(records)
        for col in NUM_COLS:
            if col not in df.columns:
                df[col] = 0.0
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0).astype(float)
        for col in CAT_COLS:
            if col not in df.columns:
                df[col] = "0" if col == "Weekend" else "Other"
            df[col] = [self._clean_categorical_value(col, v) for v in df[col]]
        return df[self.raw_cols]

    def get_overview_payload(self) -> Dict[str, Any]:
        """Trả toàn bộ số liệu chuẩn hóa từ CSV và đường cong kiểm thử thực tế trên Tập Test."""
        fpr_c, tpr_c, _ = roc_curve(self.y_test_arr, self.test_prob_champ)
        fpr_l, tpr_l, _ = roc_curve(self.y_test_arr, self.test_prob_lr)
        prec_c, rec_c, _ = precision_recall_curve(self.y_test_arr, self.test_prob_champ)
        prec_l, rec_l, _ = precision_recall_curve(self.y_test_arr, self.test_prob_lr)
        cal_true_c, cal_pred_c = calibration_curve(self.y_test_arr, self.test_prob_champ, n_bins=10)
        cal_true_l, cal_pred_l = calibration_curve(self.y_test_arr, self.test_prob_lr, n_bins=10)

        def thin_curve(xs: np.ndarray, ys: np.ndarray, max_pts: int = 120) -> List[List[float]]:
            if len(xs) <= max_pts:
                idx = np.arange(len(xs))
            else:
                idx = np.linspace(0, len(xs) - 1, max_pts, dtype=int)
            return [[round(float(xs[i]), 4), round(float(ys[i]), 4)] for i in idx]

        pv_zero_mask = self.df_clean["PageValues"] == 0
        monthly_df = (
            self.df_clean.groupby("Month")["Revenue"]
            .agg(sessions="count", purchases="sum", cr_pct=lambda s: round(float(s.mean() * 100), 2))
            .reindex([m for m in ["Feb", "Mar", "May", "June", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] if m in self.df_clean["Month"].unique()])
            .reset_index()
        )

        return {
            "meta": {
                "system_name": self.bundle.get("system_name", "Smart E-commerce Conversion"),
                "champion_name": self.champion_name,
                "load_ms": self.load_ms,
                "raw_rows": self.raw_total_rows,
                "clean_rows": int(len(self.df_clean)),
                "duplicates_removed": int(self.raw_total_rows - len(self.df_clean)),
                "train_rows": int(len(self.df_clean) - len(self.y_test_arr)),
                "test_rows": int(len(self.y_test_arr)),
                "clean_cr_pct": round(float(self.df_clean["Revenue"].mean() * 100), 2),
                "pv_zero_pct": round(float(pv_zero_mask.mean() * 100), 2),
                "pv_zero_cr_pct": round(float(self.df_clean.loc[pv_zero_mask, "Revenue"].mean() * 100), 2),
                "pv_pos_cr_pct": round(float(self.df_clean.loc[~pv_zero_mask, "Revenue"].mean() * 100), 2),
                "opt_th_f1_oof": round(self.opt_th_f1, 2),
                "opt_th_profit_oof": round(self.opt_th_profit, 2),
                "tier_thresholds": self.tier_thresholds,
                "n_features_raw": len(self.raw_cols),
                "n_features_encoded": len(self.feature_names_52),
            },
            "defaults": BIZ_DEFAULTS,
            "presets": AEON_PRESETS,
            "monthly_eda": monthly_df.to_dict(orient="records"),
            "curves": {
                "roc_champion": thin_curve(fpr_c, tpr_c),
                "roc_logistic": thin_curve(fpr_l, tpr_l),
                "pr_champion": thin_curve(rec_c, prec_c),
                "pr_logistic": thin_curve(rec_l, prec_l),
                "cal_champion": [[round(float(x), 4), round(float(y), 4)] for x, y in zip(cal_pred_c, cal_true_c)],
                "cal_logistic": [[round(float(x), 4), round(float(y), 4)] for x, y in zip(cal_pred_l, cal_true_l)],
                "base_rate": round(float(self.y_test_arr.mean()), 4),
            },
            "tables": self.tables,
        }

    def predict_single(
        self,
        session: Dict[str, Any],
        cart_vnd: Optional[float] = None,
        th_warm: Optional[float] = None,
        th_hot: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Chấm điểm trực tiếp 1 phiên truy cập bằng gói .joblib + giải thích đóng góp Log-Odds."""
        t0 = time.perf_counter()
        df_in = self._prepare_dataframe([session])

        warm_cut = float(th_warm if th_warm is not None else self.tier_thresholds["warm"])
        hot_cut = float(th_hot if th_hot is not None else self.tier_thresholds["hot"])
        cart_val = float(cart_vnd if cart_vnd is not None else BIZ_DEFAULTS["aeon_default_cart_vnd"])
        voucher_vnd = int(BIZ_DEFAULTS["aeon_warm_voucher_vnd"])

        pv_val = float(df_in["PageValues"].iloc[0])
        is_early = pv_val == 0.0

        prob_full = float(self.champion_pipe.predict_proba(df_in)[0, 1])
        prob_early = float(self.early_pipe.predict_proba(df_in[self.early_cols])[0, 1])
        prob_lr = float(self.lr_pipe.predict_proba(df_in)[0, 1])

        prob_active = prob_early if is_early else prob_full
        stage_code = "STAGE_1_EARLY" if is_early else "STAGE_2_FULL"
        stage_label = (
            "Stage 1 • Early-Session RF (16 biến, Platt-Calibrated)"
            if is_early
            else f"Stage 2 • Full-Session {self.champion_name} (17 biến)"
        )

        # Đóng góp đặc trưng cá nhân hóa từ Logistic White-box Pipeline trong .joblib
        z_vec = np.asarray(self.lr_pipe[:-1].transform(df_in)[0], dtype=float)
        contribs_raw = self.lr_coefs * z_vec
        contrib_items = [
            {
                "feature": self.feature_names_52[i],
                "beta": round(float(self.lr_coefs[i]), 4),
                "z_val": round(float(z_vec[i]), 4),
                "log_odds": round(float(contribs_raw[i]), 4),
            }
            for i in range(len(self.feature_names_52))
            if abs(contribs_raw[i]) > 1e-4
        ]
        contrib_items.sort(key=lambda d: abs(d["log_odds"]), reverse=True)

        visitor = str(df_in["VisitorType"].iloc[0])
        month_s = str(df_in["Month"].iloc[0])

        if prob_active >= hot_cut:
            tier_key = "HOT"
            tier_label = f"Tầng Nóng (P ≥ {hot_cut:.2f})"
            promo_usd = 0.0
            promo_vnd = 0
            headline = "Chống tự đốt biên lợi nhuận — Khóa phát mã giảm giá sâu"
            action_aeon = (
                "Bật thanh toán nhanh 1 chạm (VNPay / MoMo / Click-to-Pay) "
                "+ Gợi ý Cross-sell combo nhãn riêng TOPVALU để tăng giá trị giỏ hàng."
            )
        elif prob_active >= warm_cut:
            tier_key = "WARM"
            tier_label = f"Tầng Ấm ({warm_cut:.2f} ≤ P < {hot_cut:.2f})"
            promo_usd = float(BIZ_DEFAULTS["promo_cost_usd"])
            if visitor == "New_Visitor":
                promo_vnd = voucher_vnd
                headline = "Trọng tâm tối ưu ROI — Kích hoạt ưu đãi chốt đơn khách mới"
                action_aeon = (
                    f"Tung Pop-up Voucher Bạn Mới ({voucher_vnd:,}đ) + Nhắc ngưỡng Freeship có điều kiện "
                    f"(Giỏ dự kiến {cart_val:,.0f}đ) để thúc đẩy đơn hàng đầu tiên."
                )
            else:
                promo_vnd = 0
                headline = "Trọng tâm tối ưu ROI — Kích hoạt Freeship có điều kiện & Tư vấn"
                action_aeon = (
                    f"Hiển thị thanh tiến độ Freeship có điều kiện & Ưu đãi Thành viên "
                    f"(Giỏ dự kiến {cart_val:,.0f}đ) + Mở cửa sổ Live Chat tháo gỡ rào cản."
                )
        else:
            tier_key = "COLD"
            tier_label = f"Tầng Lạnh (P < {warm_cut:.2f})"
            promo_usd = 0.0
            promo_vnd = 0
            headline = "Bảo toàn ngân sách — Cắt chi phí quảng cáo & voucher trả phí"
            action_aeon = (
                "Giữ giao diện duyệt hàng tự nhiên; gợi ý đăng ký thành viên nhận bản tin ưu đãi định kỳ "
                "(365 Ngày Đều Rẻ) với chi phí biên 0đ."
            )

        if month_s == "Nov":
            action_aeon += " [Cao điểm Black Friday T11]"

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "stage_code": stage_code,
            "stage_label": stage_label,
            "is_early": is_early,
            "prob_active_pct": round(prob_active * 100, 2),
            "prob_full_pct": round(prob_full * 100, 2),
            "prob_early_pct": round(prob_early * 100, 2),
            "prob_lr_pct": round(prob_lr * 100, 2),
            "intervene_oof": bool(prob_active >= self.opt_th_profit),
            "opt_th_profit_oof": round(self.opt_th_profit, 2),
            "tier_key": tier_key,
            "tier_label": tier_label,
            "promo_cost_usd": promo_usd,
            "promo_cost_vnd": promo_vnd,
            "headline": headline,
            "action_aeon": action_aeon,
            "top_contributions": contrib_items[:8],
            "latency_ms": elapsed_ms,
        }

    def simulate_roi(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Mô phỏng trực tiếp trên 2,441 phiên Tập Test với tham số What-If tùy chỉnh."""
        aov = float(params.get("aov_usd", BIZ_DEFAULTS["aov_usd"]))
        margin = float(params.get("gross_margin", BIZ_DEFAULTS["gross_margin"]))
        c_promo = float(params.get("promo_cost_usd", BIZ_DEFAULTS["promo_cost_usd"]))
        uplift_warm = float(params.get("uplift_warm_promo", BIZ_DEFAULTS["uplift_warm_promo"]))
        uplift_uniform = float(params.get("uniform_uplift", BIZ_DEFAULTS["uniform_uplift"]))
        th_bin = float(params.get("theta_binary", self.opt_th_profit))
        th_warm = float(params.get("tier_warm_th", self.tier_thresholds["warm"]))
        th_hot = float(params.get("tier_hot_th", self.tier_thresholds["hot"]))
        if th_hot <= th_warm:
            th_hot = min(0.90, th_warm + 0.10)

        uplift_hot = float(BIZ_DEFAULTS["uplift_hot_discount"])
        uplift_cold = float(BIZ_DEFAULTS["uplift_cold_promo"])
        cross_lift = float(BIZ_DEFAULTS["cross_sell_lift_hot"])
        c_ux = float(BIZ_DEFAULTS["ux_cost_hot_usd"])

        v_ord = aov * margin
        y_arr = self.y_test_arr
        p_c = self.test_prob_champ
        p_l = self.test_prob_lr

        # 1. Đường cong lợi nhuận cơ sở (Uniform Uplift) theo ngưỡng θ
        ths = np.round(np.arange(0.10, 0.91, 0.02), 2)
        curve_champ, curve_lr = [], []
        for t in ths:
            tp_c = int(((p_c >= t) & (y_arr == 1)).sum())
            fp_c = int(((p_c >= t) & (y_arr == 0)).sum())
            net_c = tp_c * (uplift_uniform * v_ord - c_promo) - fp_c * c_promo
            curve_champ.append([float(t), round(float(net_c), 1)])

            tp_l = int(((p_l >= t) & (y_arr == 1)).sum())
            fp_l = int(((p_l >= t) & (y_arr == 0)).sum())
            net_l = tp_l * (uplift_uniform * v_ord - c_promo) - fp_l * c_promo
            curve_lr.append([float(t), round(float(net_l), 1)])

        preds_bin = (p_c >= th_bin).astype(int)
        cm_bin = confusion_matrix(y_arr, preds_bin)
        tp_b, fp_b = int(cm_bin[1, 1]), int(cm_bin[0, 1])
        cost_bin_uniform = (tp_b + fp_b) * c_promo
        net_bin_uniform = tp_b * (uplift_uniform * v_ord - c_promo) - fp_b * c_promo

        # 2. Phân tầng 3 cấp & Đối chứng Chống tự đốt lợi nhuận (Anti-Cannibalization)
        hot_m = p_c >= th_hot
        warm_m = (p_c >= th_warm) & (p_c < th_hot)
        cold_m = p_c < th_warm

        n_hot, n_warm, n_cold = int(hot_m.sum()), int(warm_m.sum()), int(cold_m.sum())
        tp_hot = int((hot_m & (y_arr == 1)).sum())
        tp_warm = int((warm_m & (y_arr == 1)).sum())
        tp_cold = int((cold_m & (y_arr == 1)).sum())

        cost_mass = len(y_arr) * c_promo
        gain_mass = (tp_hot * uplift_hot + tp_warm * uplift_warm + tp_cold * uplift_cold) * v_ord
        net_mass = gain_mass - cost_mass

        cost_naive = (n_hot + n_warm) * c_promo
        gain_naive = (tp_hot * uplift_hot + tp_warm * uplift_warm) * v_ord
        net_naive = gain_naive - cost_naive

        cost_smart = n_hot * c_ux + n_warm * c_promo
        gain_smart = (tp_hot * cross_lift + tp_warm * uplift_warm) * v_ord
        net_smart = gain_smart - cost_smart

        # 3. Phân tích Điểm hòa vốn (Break-even Uplift)
        warm_budget = n_warm * c_promo
        be_orders = (warm_budget / v_ord) if v_ord > 0 else 0.0
        be_abs_cr = (be_orders / n_warm * 100) if n_warm > 0 else 0.0
        be_alpha_warm = (warm_budget / (tp_warm * v_ord) * 100) if (tp_warm * v_ord) > 0 else 0.0
        be_alpha_sys = ((cost_smart - tp_hot * cross_lift * v_ord) / (tp_warm * v_ord) * 100) if (tp_warm * v_ord) > 0 else 0.0

        # 4. Ma trận độ nhạy 5x5 (AOV x Promo Cost)
        aov_grid = BIZ_DEFAULTS["sensitivity_aov_grid"]
        cost_grid = BIZ_DEFAULTS["sensitivity_cost_grid"]
        sens_cells = []
        for ri, av in enumerate(aov_grid):
            vo = av * margin
            for ci, cp in enumerate(cost_grid):
                nv = (tp_hot * cross_lift * vo + tp_warm * uplift_warm * vo) - (n_hot * c_ux + n_warm * cp)
                sens_cells.append([ci, ri, round(float(nv), 1)])

        def tier_stat(label: str, key: str, mask: np.ndarray, cost_val: float, action: str) -> Dict[str, Any]:
            cnt = int(mask.sum())
            pos = int((mask & (y_arr == 1)).sum())
            return {
                "key": key,
                "label": label,
                "sessions": cnt,
                "traffic_pct": round(cnt / len(y_arr) * 100, 2) if len(y_arr) else 0.0,
                "orders": pos,
                "cr_pct": round(pos / cnt * 100, 2) if cnt else 0.0,
                "avg_prob_pct": round(float(p_c[mask].mean() * 100), 2) if cnt else 0.0,
                "cost_usd": round(cost_val, 1),
                "action": action,
            }

        return {
            "kpis": {
                "uniform_binary_net": round(net_bin_uniform, 1),
                "uniform_binary_roi": round((net_bin_uniform / cost_bin_uniform * 100) if cost_bin_uniform > 0 else 0.0, 1),
                "uniform_binary_intervened": tp_b + fp_b,
                "mass_net": round(net_mass, 1),
                "mass_roi": round((net_mass / cost_mass * 100) if cost_mass > 0 else 0.0, 1),
                "naive_ac_net": round(net_naive, 1),
                "naive_ac_roi": round((net_naive / cost_naive * 100) if cost_naive > 0 else 0.0, 1),
                "smart_3tier_net": round(net_smart, 1),
                "smart_3tier_roi": round((net_smart / cost_smart * 100) if cost_smart > 0 else 0.0, 1),
                "smart_vs_naive_multiple": round(net_smart / net_naive, 2) if net_naive > 0 else None,
                "budget_saved_pct": round((1.0 - cost_smart / cost_mass) * 100, 1) if cost_mass > 0 else 0.0,
            },
            "breakeven": {
                "v_order_usd": round(v_ord, 2),
                "warm_budget_usd": round(warm_budget, 1),
                "min_incremental_orders": round(be_orders, 1),
                "min_abs_cr_lift_pct": round(be_abs_cr, 2),
                "alpha_warm_only_pct": round(be_alpha_warm, 2),
                "alpha_system_pct": round(be_alpha_sys, 2),
            },
            "curves": {
                "uniform_champion": curve_champ,
                "uniform_logistic": curve_lr,
                "theta_selected": round(th_bin, 2),
            },
            "sensitivity": {
                "aov_labels": [f"AOV ${a}" for a in aov_grid],
                "cost_labels": [f"${c:.1f}" for c in cost_grid],
                "cells": sens_cells,
            },
            "tiers": [
                tier_stat(
                    f"1. Tầng Nóng (P ≥ {th_hot:.2f})",
                    "HOT",
                    hot_m,
                    n_hot * c_ux,
                    "Khóa giảm giá sâu (0đ Voucher); bật Thanh toán 1 chạm & gợi ý Cross-sell combo.",
                ),
                tier_stat(
                    f"2. Tầng Ấm ({th_warm:.2f} ≤ P < {th_hot:.2f})",
                    "WARM",
                    warm_m,
                    n_warm * c_promo,
                    "Dồn ngân sách ROI: Kích hoạt Freeship có điều kiện / Voucher khách mới & Live Chat.",
                ),
                tier_stat(
                    f"3. Tầng Lạnh (P < {th_warm:.2f})",
                    "COLD",
                    cold_m,
                    0.0,
                    "Cắt 100% chi phí quảng cáo/voucher trả phí; nuôi dưỡng tự nhiên qua bản tin thành viên.",
                ),
            ],
        }

    def score_batch(self, mode: str = "sample_test", csv_text: Optional[str] = None) -> Dict[str, Any]:
        """Chấm điểm hàng loạt bằng vector hóa trực tiếp trên gói .joblib (Stage 1 + Stage 2)."""
        t0 = time.perf_counter()
        if mode == "csv_text" and csv_text:
            raw_df = pd.read_csv(io.StringIO(csv_text))
            has_actual = "Revenue" in raw_df.columns
            actual_rev = (
                raw_df["Revenue"].astype(str).str.lower().isin(["1", "true", "1.0"]).astype(int).to_numpy()
                if has_actual
                else None
            )
            df_in = self._prepare_dataframe(raw_df.to_dict(orient="records"))
        elif mode == "sample_300":
            sub = self.df_clean.sample(n=min(300, len(self.df_clean)), random_state=SPLIT_CONFIG["random_state"]).reset_index(drop=True)
            has_actual = True
            actual_rev = sub["Revenue"].astype(int).to_numpy()
            df_in = self._prepare_dataframe(sub.to_dict(orient="records"))
        else:
            has_actual = True
            actual_rev = self.y_test_arr
            df_in = self.X_test.reset_index(drop=True)

        pv_arr = df_in["PageValues"].to_numpy(dtype=float)
        early_mask = pv_arr == 0.0

        probs_full = self.champion_pipe.predict_proba(df_in)[:, 1]
        probs_active = probs_full.copy()
        if early_mask.any():
            probs_active[early_mask] = self.early_pipe.predict_proba(df_in.loc[early_mask, self.early_cols])[:, 1]

        th_hot = float(self.tier_thresholds["hot"])
        th_warm = float(self.tier_thresholds["warm"])
        c_promo = float(BIZ_DEFAULTS["promo_cost_usd"])
        voucher_vnd = int(BIZ_DEFAULTS["aeon_warm_voucher_vnd"])

        hot_m = probs_active >= th_hot
        warm_m = (probs_active >= th_warm) & (probs_active < th_hot)
        cold_m = probs_active < th_warm

        rows_out = []
        for idx in range(len(df_in)):
            p_val = float(probs_active[idx])
            is_e = bool(early_mask[idx])
            vis = str(df_in["VisitorType"].iloc[idx])
            if p_val >= th_hot:
                tk, tl = "HOT", "Tầng Nóng"
                act = "Khóa giảm sâu • Thanh toán 1 chạm + Cross-sell"
            elif p_val >= th_warm:
                tk, tl = "WARM", "Tầng Ấm"
                act = f"Voucher Bạn Mới {voucher_vnd:,}đ + Freeship" if vis == "New_Visitor" else "Nhắc Freeship có điều kiện + Live Chat"
            else:
                tk, tl = "COLD", "Tầng Lạnh"
                act = "Cắt quảng cáo trả phí (0đ)"

            row_item = {
                "idx": idx + 1,
                "stage": "Stage 1 (Early)" if is_e else "Stage 2 (Full)",
                "ProductRelated": int(round(float(df_in["ProductRelated"].iloc[idx]))),
                "ProductRelated_Duration": round(float(df_in["ProductRelated_Duration"].iloc[idx]), 1),
                "BounceRates": round(float(df_in["BounceRates"].iloc[idx]), 4),
                "ExitRates": round(float(df_in["ExitRates"].iloc[idx]), 4),
                "PageValues": round(float(df_in["PageValues"].iloc[idx]), 2),
                "Month": str(df_in["Month"].iloc[idx]),
                "VisitorType": vis,
                "Weekend": int(df_in["Weekend"].iloc[idx]),
                "prob_pct": round(p_val * 100, 2),
                "prob_full_pct": round(float(probs_full[idx]) * 100, 2),
                "tier_key": tk,
                "tier_label": tl,
                "action": act,
                "actual_revenue": int(actual_rev[idx]) if has_actual and actual_rev is not None else None,
            }
            rows_out.append(row_item)

        elapsed_ms = int(round((time.perf_counter() - t0) * 1000))
        n_tot = len(df_in)
        hot_n, warm_n, cold_n = int(hot_m.sum()), int(warm_m.sum()), int(cold_m.sum())
        warm_new_n = int((warm_m & (df_in["VisitorType"].to_numpy() == "New_Visitor")).sum())

        hot_ord = int((hot_m & (actual_rev == 1)).sum()) if has_actual and actual_rev is not None else None
        warm_ord = int((warm_m & (actual_rev == 1)).sum()) if has_actual and actual_rev is not None else None
        cold_ord = int((cold_m & (actual_rev == 1)).sum()) if has_actual and actual_rev is not None else None

        return {
            "summary": {
                "total_rows": n_tot,
                "early_stage_rows": int(early_mask.sum()),
                "full_stage_rows": int((~early_mask).sum()),
                "avg_prob_pct": round(float(probs_active.mean() * 100), 2) if n_tot else 0.0,
                "hot_count": hot_n,
                "warm_count": warm_n,
                "cold_count": cold_n,
                "hot_pct": round(hot_n / n_tot * 100, 2) if n_tot else 0.0,
                "warm_pct": round(warm_n / n_tot * 100, 2) if n_tot else 0.0,
                "cold_pct": round(cold_n / n_tot * 100, 2) if n_tot else 0.0,
                "hot_actual_orders": hot_ord,
                "warm_actual_orders": warm_ord,
                "cold_actual_orders": cold_ord,
                "hot_cr_pct": round(hot_ord / hot_n * 100, 2) if (hot_ord is not None and hot_n > 0) else None,
                "warm_cr_pct": round(warm_ord / warm_n * 100, 2) if (warm_ord is not None and warm_n > 0) else None,
                "cold_cr_pct": round(cold_ord / cold_n * 100, 2) if (cold_ord is not None and cold_n > 0) else None,
                "est_promo_budget_usd": round(warm_n * c_promo, 1),
                "warm_new_visitors": warm_new_n,
                "est_aeon_voucher_vnd": warm_new_n * voucher_vnd,
                "has_actual": has_actual,
                "elapsed_ms": elapsed_ms,
            },
            "rows": rows_out,
        }
