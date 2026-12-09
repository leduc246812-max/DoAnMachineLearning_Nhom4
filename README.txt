1. YÊU CẦU MÔI TRƯỜNG (PREREQUISITES)
--------------------------------------------------------------------------------
- Hệ điều hành : Windows 10 / 11 (64-bit), macOS hoặc Linux.
- Python       : Phiên bản Python 3.10 trở lên (khuyến nghị Python 3.11+).
                 Lưu ý khi cài Python trên Windows cần tích chọn "Add Python to PATH".
- Công cụ mở   : Visual Studio Code (cài đặt Extension "Python" và "Jupyter")
                 hoặc Jupyter Notebook / JupyterLab.
- Trình duyệt  : Google Chrome, Microsoft Edge hoặc Firefox (để mở giao diện Web).


2. CẤU TRÚC THƯ MỤC MÃ NGUỒN (smart_ecommerce_conversion/)
--------------------------------------------------------------------------------
Toàn bộ mã nguồn sử dụng đường dẫn tương đối tự động (pathlib.Path), không phụ
thuộc vào ổ đĩa cá nhân. Chỉ cần giữ các tệp nằm chung trong thư mục dự án:

[A] Nhóm tệp huấn luyện & gói mô hình học máy:
  - Do_An_Cuoi_Ky_ML_Du_Doan_Mua_Hang_Full_Pipeline.ipynb
      Tập Jupyter Notebook chứa toàn bộ mã nguồn thực nghiệm: làm sạch dữ liệu,
      phân tích khám phá (EDA), đường ống ImbPipeline 6 bước chống rò rỉ dữ liệu,
      đối sánh 6 mô hình, Ablation Study, tinh chỉnh siêu tham số 5-Fold CV,
      giải thích XAI, kiến trúc suy luận 2 tầng, mô phỏng ROI và xuất gói .joblib.
  - ecommerce_ml_production_bundle.joblib
      Gói mô hình tuần tự hóa đã huấn luyện sẵn (~185 MB), đóng gói đồng bộ 3 nhánh:
      (1) Stage 1: Early-Session Random Forest 16 biến bọc hiệu chuẩn Platt Scaling;
      (2) Stage 2: Full-Session Champion Random Forest (Tuned) 17 biến;
      (3) Hồi quy Logistic điều chuẩn L1 (hộp trắng giải thích Log-Odds từng phiên);
      kèm từ điển ngưỡng tối ưu Out-of-Fold (theta* = 0.40; ranh giới 0.35 và 0.65).

[B] Nhóm tệp ứng dụng Web FastAPI (SmartConvert ML):
  - config.py            : Cấu hình đường dẫn tương đối, tham số kinh tế mặc định,
                           4 kịch bản AEON Eshop PoC và 3 lớp Transformer tùy chỉnh
                           (QuantileWinsorizer, RareCategoryGrouper, BinaryIntCaster).
  - inference_service.py : Lõi suy luận InferenceEngine điều phối tự động Stage 1 /
                           Stage 2, giải thích Log-Odds, chấm lô CSV và tính ROI 5x5.
  - app.py               : Máy chủ FastAPI + Uvicorn cung cấp 4 điểm cuối REST API:
                           GET /api/overview, POST /api/predict,
                           POST /api/batch-score, POST /api/simulate-roi.
  - chay_web.bat         : Tệp chạy tự động trên Windows (nếu đi kèm thư mục nộp).
  - requirements.txt     : Danh sách thư viện Python cần thiết để chạy ứng dụng.
  - web/                 : Giao diện người dùng 4 phân khu (index.html, styles.css,
                           app.js, kinetic_motion.js, vendor/echarts.min.js).

[C] Nhóm tệp dữ liệu và bảng/hình đối chứng thực nghiệm:
  - online_shoppers_intention.csv           : Tập dữ liệu gốc UCI (12.330 phiên).
  - online_shoppers_cleaned.csv             : Tập dữ liệu sạch sau khử trùng (12.205 phiên).
  - online_shoppers_train_processed.csv     : Tập Train sau chuẩn hóa & OHE (9.764 phiên, 52 biến).
  - online_shoppers_test_processed.csv      : Tập Test độc lập (2.441 phiên, 52 biến).
  - online_shoppers_train_smotenc.csv       : Tập Train sau cân bằng SMOTENC (16.476 phiên, 50:50).
  - online_shoppers_val_oof_predictions.csv : Tập dự đoán Validation 5-Fold Out-of-Fold (9.764 phiên).
  - Bang_Doi_Chieu_Train_Val_Test.csv       : Bảng đối chiếu chỉ số Train - Validation - Test.
  - Bang_4_1_*.csv -> Bang_5_4_*.csv & Hình/: Các bảng số liệu và biểu đồ xuất từ Notebook.


3. HƯỚNG DẪN CHẠY ỨNG DỤNG WEB DEMO (NHANH NHẤT - KHÔNG CẦN TRAIN LẠI)
--------------------------------------------------------------------------------
Vì gói mô hình ecommerce_ml_production_bundle.joblib đã được huấn luyện và đóng
gói sẵn, thầy/cô và các bạn có thể mở trực tiếp giao diện Web ngay lập tức:

* CÁCH 1: Mở bằng Visual Studio Code hoặc Command Prompt / PowerShell (Khuyên dùng)
  - Bước 1: Mở thư mục "smart_ecommerce_conversion" trong VS Code (chọn menu
            File -> Open Folder...), sau đó nhấn Ctrl + ` để mở cửa sổ Terminal
            (hoặc gõ "cmd" lên thanh địa chỉ thư mục trong File Explorer rồi Enter).
  - Bước 2: Cài đặt các thư viện cần thiết bằng lệnh:
            pip install -r requirements.txt
  - Bước 3: Khởi chạy máy chủ Web bằng lệnh:
            python app.py
  - Bước 4: Đợi khoảng 2 - 4 giây để hệ thống nạp gói .joblib vào RAM. Trình duyệt
            sẽ tự động mở giao diện Web tại địa chỉ:
            http://127.0.0.1:8000
            (Nếu trình duyệt không tự bật, hãy copy đường dẫn http://127.0.0.1:8000
            dán vào Chrome hoặc Edge).
  - Bước 5: Để chuyển giao diện nền sáng rõ nét khi chiếu máy chiếu, bấm nút
            "CHẾ ĐỘ: SÁNG (MÁY CHIẾU)" ở góc dưới bên trái thanh điều hướng.
  - Bước 6: Khi sử dụng xong, quay lại cửa sổ Terminal nhấn Ctrl + C để tắt server.

* CÁCH 2: Chạy nhanh trên Windows (nếu trong thư mục có tệp chay_web.bat)
  - Nhấp đúp chuột vào tệp "chay_web.bat", tệp lệnh sẽ tự kiểm tra thư viện và
    khởi chạy trực tiếp ứng dụng tại http://127.0.0.1:8000.


4. HƯỚNG DẪN MỞ VÀ CHẠY LẠI FILE JUPYTER NOTEBOOK (.IPYNB)
--------------------------------------------------------------------------------
* Xem mã nguồn và kết quả có sẵn:
  - Mở tệp "Do_An_Cuoi_Ky_ML_Du_Doan_Mua_Hang_Full_Pipeline.ipynb" bằng VS Code
    hoặc Jupyter Notebook. Toàn bộ kết quả đầu ra (bảng số liệu, chỉ số đánh giá
    và biểu đồ) đã được chạy hoàn chỉnh và lưu sẵn bên dưới từng ô code.

* Nếu muốn chạy lại toàn bộ quy trình huấn luyện từ đầu (Run All):
  - Bước 1: Cài đặt đầy đủ cả thư viện học máy lẫn thư viện vẽ biểu đồ & kiểm định VIF:
            pip install -r requirements.txt matplotlib seaborn scipy statsmodels jupyter ipykernel
  - Bước 2: Đảm bảo tệp dữ liệu gốc "online_shoppers_intention.csv" nằm cùng thư mục
            với tệp Notebook (.ipynb).
  - Bước 3: Trong VS Code / Jupyter, chọn Kernel Python tương ứng ở góc phải phía trên
            và nhấn "Run All" (hoặc nhấn Shift + Enter để chạy lần lượt từng ô lệnh).
            Thời gian chạy lại toàn bộ quá trình tinh chỉnh siêu tham số 5-Fold CV
            và kiểm định hoán vị khoảng 3 - 6 phút tùy cấu hình CPU.


5. XỬ LÝ NHANH MỘT SỐ TÌNH HUỐNG THƯỜNG GẶP (TROUBLESHOOTING)
--------------------------------------------------------------------------------
1) Báo lỗi "ModuleNotFoundError: No module named ...":
   -> Chạy lại lệnh cài đặt đúng với trình thông dịch Python đang dùng:
      python -m pip install -r requirements.txt

2) Xuất hiện dòng chữ "InconsistentVersionWarning: Trying to unpickle estimator...":
   -> Đây chỉ là cảnh báo thông thường của scikit-learn khi máy người mở cài phiên
      bản tiểu mục mới hơn lúc xuất gói .joblib (ví dụ 1.9.1 so với 1.9.0). Mô hình
      vẫn tương thích và hoạt động chính xác 100%, không phải lỗi chương trình.

3) Báo lỗi cổng 8000 đang bận ("Address already in use" / WinError 10048):
   -> Đổi sang cổng khác (ví dụ 8080) trước khi chạy:
      - Trên PowerShell : $env:APP_PORT="8080"; python app.py
      - Trên CMD        : set APP_PORT=8080 && python app.py
      Sau đó truy cập tại địa chỉ http://127.0.0.1:8080.
================================================================================
