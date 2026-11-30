# Hit 1M – nhạc tiếng Anh trên 1 triệu like

- **Danh sách**: GitHub Actions chạy mỗi sáng thứ Hai, lấy bài tiếng Anh có ≥ 1 triệu like trên YouTube (`scripts/update.mjs`), lưu vào `data/songs.json`.
- **Lời bài hát**: lấy từ LRCLIB, hiện theo từng câu (karaoke).
- **Hai cách phát (đổi ở nút ⚙, đều miễn phí, không cần Premium)**:
  1. *App nhạc trên điện thoại* (YouTube Music / Spotify / Apple Music): bấm "Phát", app nhạc mở ra; lời chạy theo đồng hồ, chạm vào câu đang hát để căn lại.
  2. *Phát ngay trong app* qua YouTube: lời khớp chính xác từng giây, có khung video nhỏ.

## Cài đặt (làm một lần, ~10 phút)

1. **YouTube API key** (miễn phí): console.cloud.google.com → tạo project → bật *YouTube Data API v3* → Credentials → Create API key.
2. **GitHub**: tạo repo, đẩy toàn bộ thư mục này lên.
   - Settings → Secrets and variables → Actions → New secret: `YOUTUBE_API_KEY`.
   - Settings → Pages → Deploy from branch → `main` / root.
   - Actions → "Cập nhật bài hát hàng tuần" → Run workflow (tạo danh sách lần đầu).
3. **Điện thoại**: mở địa chỉ trang Pages → "Thêm vào Màn hình chính" (iPhone: Safari → Chia sẻ; Android: Chrome → Cài đặt ứng dụng).

## Lưu ý

- Lọc "tiếng Anh" dựa vào thông tin kênh khai báo nên đôi khi sót; muốn loại một bài, thêm id video vào `data/blocklist.json`.
- Chế độ app ngoài không biết nhạc đang ở giây nào, nên lời có thể lệch vài giây lúc đầu: chạm câu đang hát, hoặc dùng ±0,5s.
- Chế độ YouTube và YouTube Music (bản miễn phí) sẽ dừng khi tắt màn hình; dùng Spotify bản miễn phí nếu muốn nghe khi khoá máy.
